-- 0152_campaign_review_records (campaign path phase E, Luke decided Q305 and Q318 on 10 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-10_0152_campaign_review_records_SUPABASE.sql
-- (same DDL plus one grid of checks). Safe before the code: two empty tables nothing reads yet.
-- plan_publish_notes: the one-line note for a published version (what changed this round).
--   AVA may draft it, a person saves it; an empty note means "not needed". Editing archives
--   the old row (archive, never delete). One active row per (mba, version).
-- campaign_approvals: a client approval (signed MBA or approval email) uploaded against a
--   published version. The file is in the campaign's 07. MBA & PO folder; the row points at
--   it (web_url, drive_item_id). Remove archives the row; the file stays in Teams.
-- RLS on, no policies, no ava grant. Marker 0152_campaign_review_records.
-- Mirror: db/schema/campaignReview.ts, snapshot db/drizzle/0060 (journal idx 57, prevId on 0059).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0152_campaign_review_records') THEN
    RAISE NOTICE '0152 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.plan_publish_notes') IS NOT NULL OR to_regclass('public.campaign_approvals') IS NOT NULL THEN
    RAISE EXCEPTION 'plan_publish_notes or campaign_approvals already exists without the 0152 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.plan_publish_notes (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number      text NOT NULL,
    version_number  integer NOT NULL,
    note            text NOT NULL,
    ava_drafted     boolean NOT NULL DEFAULT false,
    written_by      text NOT NULL,
    written_at      timestamptz NOT NULL DEFAULT now(),
    archived_at     timestamptz,
    archived_by     text,
    CONSTRAINT plan_publish_notes_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT plan_publish_notes_version_check CHECK (version_number > 0),
    CONSTRAINT plan_publish_notes_note_check CHECK (char_length(note) <= 300),
    CONSTRAINT plan_publish_notes_written_by_check CHECK (written_by = lower(btrim(written_by)) AND char_length(written_by) BETWEEN 3 AND 320)
  );
  CREATE UNIQUE INDEX plan_publish_notes_active_uq ON public.plan_publish_notes (mba_number, version_number) WHERE archived_at IS NULL;
  ALTER TABLE public.plan_publish_notes ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.plan_publish_notes IS
    'One-line note per published plan version (Q318): what changed in this round. AVA may draft it; a person saves it. Empty note = not needed. Editing archives the old row. Staff only.';

  CREATE TABLE public.campaign_approvals (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number      text NOT NULL,
    version_number  integer NOT NULL,
    approved_on     date NOT NULL,
    file_name       text NOT NULL,
    web_url         text NOT NULL,
    drive_item_id   text NOT NULL,
    uploaded_by     text NOT NULL,
    uploaded_at     timestamptz NOT NULL DEFAULT now(),
    archived_at     timestamptz,
    archived_by     text,
    CONSTRAINT campaign_approvals_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT campaign_approvals_version_check CHECK (version_number > 0),
    CONSTRAINT campaign_approvals_web_url_check CHECK (web_url LIKE 'https://%'),
    CONSTRAINT campaign_approvals_uploaded_by_check CHECK (uploaded_by = lower(btrim(uploaded_by)) AND char_length(uploaded_by) BETWEEN 3 AND 320)
  );
  CREATE INDEX campaign_approvals_mba_idx ON public.campaign_approvals (mba_number) WHERE archived_at IS NULL;
  ALTER TABLE public.campaign_approvals ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.campaign_approvals IS
    'Client approvals (signed MBA or approval email) uploaded against a published plan version (Q305). The file lives in the campaign''s 07. MBA & PO folder; this row points at it. Remove archives. Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0152_campaign_review_records', 'plan_publish_notes + campaign_approvals for the review step (phase E). RLS on, no ava grant.');
END
$$;
