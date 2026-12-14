-- 0162 opportunities (New business NB1). Supabase SQL Editor: paste this whole file and press Run once.
-- Safe to run twice: the second run does nothing. The last result is one row of checks: every column should say true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0162_opportunities') THEN
    RAISE NOTICE '0162 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.opportunities') IS NOT NULL OR to_regclass('public.opportunity_stage_events') IS NOT NULL THEN
    RAISE EXCEPTION 'opportunities already exists without the 0162 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.opportunities (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name              text NOT NULL,
    client_id         bigint,
    stage             text NOT NULL DEFAULT 'lead',
    owner_email       text NOT NULL,
    value_cents       bigint,
    source            text,
    next_step         text,
    next_step_due     date,
    nda               boolean NOT NULL DEFAULT false,
    notes             text,
    lost_reason       text,
    codex_project_id  bigint,
    teams_status      text NOT NULL DEFAULT 'none',
    teams_error       text,
    team_id           text,
    channel_id        text,
    channel_web_url   text,
    folder_item_id    text,
    folder_web_url    text,
    created_by        text NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    closed_at         timestamptz,
    archived_at       timestamptz,
    archived_by       text,
    CONSTRAINT opportunities_client_id_clients_id_fk FOREIGN KEY (client_id) REFERENCES public.clients (id) ON DELETE SET NULL,
    CONSTRAINT opportunities_codex_project_id_codex_projects_id_fk FOREIGN KEY (codex_project_id) REFERENCES public.codex_projects (id) ON DELETE SET NULL,
    CONSTRAINT opportunities_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    CONSTRAINT opportunities_stage_check CHECK (stage IN ('lead', 'rfp', 'pitch', 'won', 'lost')),
    CONSTRAINT opportunities_owner_check CHECK (owner_email = lower(btrim(owner_email)) AND char_length(owner_email) BETWEEN 3 AND 320),
    CONSTRAINT opportunities_value_check CHECK (value_cents IS NULL OR value_cents >= 0),
    CONSTRAINT opportunities_source_check CHECK (source IS NULL OR source IN ('referral', 'tender', 'inbound', 'outbound')),
    CONSTRAINT opportunities_next_step_check CHECK (next_step IS NULL OR char_length(next_step) <= 300),
    CONSTRAINT opportunities_notes_check CHECK (notes IS NULL OR char_length(notes) <= 4000),
    CONSTRAINT opportunities_lost_reason_check CHECK (lost_reason IS NULL OR char_length(lost_reason) <= 500),
    CONSTRAINT opportunities_teams_status_check CHECK (teams_status IN ('none', 'pending', 'ready', 'failed', 'linked'))
  );
  -- One opportunity per channel.
  CREATE UNIQUE INDEX opportunities_channel_uq ON public.opportunities (channel_id) WHERE channel_id IS NOT NULL AND archived_at IS NULL;
  CREATE INDEX opportunities_stage_idx ON public.opportunities (stage) WHERE archived_at IS NULL;
  ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.opportunities IS
    'New business opportunities (NB1, Q360-369): stage lead/rfp/pitch/won/lost, owner, expected total billing ex GST in cents, New Business Team channel. Archive, never delete. Staff only.';

  CREATE TABLE public.opportunity_stage_events (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    opportunity_id  bigint NOT NULL,
    from_stage      text,
    to_stage        text NOT NULL,
    changed_by      text NOT NULL,
    changed_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT opportunity_stage_events_opportunity_id_opportunities_id_fk FOREIGN KEY (opportunity_id) REFERENCES public.opportunities (id) ON DELETE CASCADE
  );
  CREATE INDEX opportunity_stage_events_opp_idx ON public.opportunity_stage_events (opportunity_id, changed_at);
  ALTER TABLE public.opportunity_stage_events ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.opportunity_stage_events IS 'Every opportunity stage change, who and when. Never edited.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0162_opportunities', 'opportunities + opportunity_stage_events for New business (NB1). RLS on, no ava grant.');
END
$$;

-- ===================== Checks (read only, one row) =====================
SELECT
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0162_opportunities') AS marker_written,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.opportunities'::regclass) AS opportunities_rls_on,
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.opportunity_stage_events'::regclass) AS stage_events_rls_on,
  (SELECT count(*) = 0 FROM public.opportunities) AS opportunities_empty_or_yours,
  NOT EXISTS (
    SELECT 1 FROM information_schema.role_table_grants
    WHERE grantee = 'ava_readonly' AND table_name IN ('opportunities', 'opportunity_stage_events')
  ) AS no_ava_grant;

-- ===================== Rollback (only if you must undo, before anyone uses it) =====================
-- BEGIN;
-- DROP TABLE public.opportunity_stage_events;
-- DROP TABLE public.opportunities;
-- DELETE FROM public.migration_markers WHERE key = '0162_opportunities';
-- COMMIT;
