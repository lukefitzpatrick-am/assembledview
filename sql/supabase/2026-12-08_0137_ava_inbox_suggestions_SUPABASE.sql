-- 0137_ava_inbox_suggestions: guarded run file for Luke.
-- Paste into the Supabase SQL Editor and run it. One block does the change and
-- checks itself; if any check fails, nothing is changed.
--
-- What it does
--   Creates two empty tables for Ava's task suggestions from your own mail,
--   Teams chats and calendar: ava_inbox_suggestions (a title, a one-line note
--   and a link back per suggestion, never the message text, owner only) and
--   ava_inbox_scans (when each person's list was last refreshed). RLS on, no
--   policies, no grant to Ava's read-only role. Touches no existing rows.
--   If ava_action_log (0131) is already in, it also lets that log record
--   client brain saves (Q82). Safe to run before or after 0131.
--   Nothing reads these tables until the new code is deployed.
--   It also turns on three switches you approved (Q162, Q163): Microsoft 365
--   in Tasks (codex_links, codex_m365) and Ava's server taint record
--   (ava_taint_record). Each stays off in the app until its own SQL (0127,
--   0128, 0132) has run, so this file is safe to run now, before the release.
--   Tasks itself must already be on. My list then turns on by itself: only
--   you for 14 days from your first reading, then all staff.
--
-- Undo the switches (only if you want them off again):
--   UPDATE public.feature_switches SET enabled = false, updated_at = now(), updated_by_name = 'undo 0137'
--    WHERE key IN ('codex_links', 'codex_m365', 'ava_taint_record');

-- ===================== 1. BEFORE (read only) =====================
SELECT to_regclass('public.ava_inbox_suggestions') AS suggestions, to_regclass('public.ava_inbox_scans') AS scans; -- NULL, NULL on a first run; the names if an earlier copy ran (that's fine)

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  n integer;
BEGIN
  -- First run creates the tables. If an earlier copy of this file already ran, it skips to the
  -- additions below, so running this copy is safe either way.
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0137_ava_inbox_suggestions') THEN
  CREATE TABLE public.ava_inbox_suggestions (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_email     text NOT NULL,
    source_kind     text NOT NULL,
    source_ref      text NOT NULL,
    source_link     text,
    received_at     timestamptz,
    kind            text NOT NULL,
    title           text NOT NULL,
    note            text,
    due_date        date,
    client_id       bigint REFERENCES public.clients(id) ON DELETE SET NULL,
    status          text NOT NULL DEFAULT 'proposed',
    created_task_id bigint REFERENCES public.tasks(id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    decided_at      timestamptz,
    CONSTRAINT ava_inbox_suggestions_source_unique UNIQUE (owner_email, source_kind, source_ref),
    CONSTRAINT ava_inbox_suggestions_source_kind_check CHECK (source_kind IN ('mail', 'teams', 'calendar')),
    CONSTRAINT ava_inbox_suggestions_kind_check CHECK (kind IN ('action', 'reply', 'meeting')),
    CONSTRAINT ava_inbox_suggestions_status_check CHECK (status IN ('proposed', 'accepted', 'dismissed')),
    CONSTRAINT ava_inbox_suggestions_title_check CHECK (length(title) BETWEEN 1 AND 200),
    CONSTRAINT ava_inbox_suggestions_note_check CHECK (note IS NULL OR length(note) <= 300),
    CONSTRAINT ava_inbox_suggestions_ref_check CHECK (length(source_ref) <= 512),
    CONSTRAINT ava_inbox_suggestions_link_check CHECK (source_link IS NULL OR (length(source_link) <= 2000 AND source_link LIKE 'https://%')),
    CONSTRAINT ava_inbox_suggestions_owner_check CHECK (owner_email = lower(owner_email))
  );
  CREATE INDEX idx_ava_inbox_suggestions_owner ON public.ava_inbox_suggestions (owner_email, status, created_at);
  COMMENT ON TABLE public.ava_inbox_suggestions IS
    'Ava task suggestions from a person''s own mail, Teams chats and calendar (Q88). Owner only. A title, a one-line note and a link back; never the message text. Unaccepted rows are deleted after 14 days.';
  ALTER TABLE public.ava_inbox_suggestions ENABLE ROW LEVEL SECURITY;

  CREATE TABLE public.ava_inbox_scans (
    owner_email text PRIMARY KEY,
    scanned_at  timestamptz NOT NULL DEFAULT now(),
    first_scanned_at timestamptz,
    last_error  text,
    CONSTRAINT ava_inbox_scans_owner_check CHECK (owner_email = lower(owner_email)),
    CONSTRAINT ava_inbox_scans_error_check CHECK (last_error IS NULL OR length(last_error) <= 200)
  );
  COMMENT ON TABLE public.ava_inbox_scans IS 'When each person''s Ava task list was last refreshed from mail, Teams and calendar (once a day plus Refresh).';
  ALTER TABLE public.ava_inbox_scans ENABLE ROW LEVEL SECURITY;

  END IF;

  -- Added after the first copy of this file: the first reading that reached a source (starts Q105's two weeks).
  ALTER TABLE public.ava_inbox_scans ADD COLUMN IF NOT EXISTS first_scanned_at timestamptz;

  -- Q82: brain saves are logged too. Widen 0131's check when 0131 is already in.
  IF to_regclass('public.ava_action_log') IS NOT NULL THEN
    ALTER TABLE public.ava_action_log DROP CONSTRAINT IF EXISTS ava_action_log_action_check;
    ALTER TABLE public.ava_action_log ADD CONSTRAINT ava_action_log_action_check
      CHECK (action IN ('codex_task_create', 'm365_mail_draft', 'plan_draft', 'billing_revision', 'client_brain_save'));
  END IF;

  -- Q163 and Q162 (Luke, 8 Dec): turn on Microsoft 365 in Tasks (codex_links, codex_m365) and
  -- Ava's server taint record (ava_taint_record), so nobody has to press a switch. Safe before
  -- their code or SQL is in: the app keeps each one off until its own migration has run
  -- (0127, 0128, 0132), and Tasks itself (codex_v2 / CODEX_V2) must already be on. A switch
  -- someone already set is left as it is.
  INSERT INTO public.feature_switches (key, enabled, updated_at, updated_by, updated_by_name, note)
  SELECT k, true, now(), NULL, 'SQL 0137 (Luke)', 'Turned on by 0137, Luke Q162/Q163, 8 Dec 2026'
  FROM unnest(ARRAY['codex_links', 'codex_m365', 'ava_taint_record']) AS k
  WHERE NOT EXISTS (SELECT 1 FROM public.feature_switches f WHERE f.key = k);
  INSERT INTO public.feature_switch_events (key, from_enabled, to_enabled, changed_by, changed_by_name, note)
  SELECT k, NULL, true, NULL, 'SQL 0137 (Luke)', 'Turned on by 0137, Luke Q162/Q163, 8 Dec 2026'
  FROM unnest(ARRAY['codex_links', 'codex_m365', 'ava_taint_record']) AS k
  -- Only the rows added just now (same transaction, so the same now()).
  WHERE EXISTS (SELECT 1 FROM public.feature_switches f WHERE f.key = k AND f.updated_by_name = 'SQL 0137 (Luke)' AND f.updated_at = now());

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0137_ava_inbox_suggestions', 'ava_inbox_suggestions + ava_inbox_scans (Ava mail/Teams/calendar suggestions, owner only). RLS on, no policies, no ava grant. Widens ava_action_log action check for client_brain_save. Turns on codex_links, codex_m365, ava_taint_record if unset.')
  ON CONFLICT (key) DO NOTHING;

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ava_inbox_suggestions';
  IF n <> 15 THEN RAISE EXCEPTION 'expected 15 columns on ava_inbox_suggestions, found %', n; END IF;
  SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ava_inbox_scans';
  IF n <> 4 THEN RAISE EXCEPTION 'expected 4 columns on ava_inbox_scans, found %', n; END IF;
  SELECT count(*) INTO n FROM pg_class WHERE oid IN ('public.ava_inbox_suggestions'::regclass, 'public.ava_inbox_scans'::regclass) AND relrowsecurity;
  IF n <> 2 THEN RAISE EXCEPTION 'RLS is not on for both tables'; END IF;
  SELECT count(*) INTO n FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name IN ('ava_inbox_suggestions', 'ava_inbox_scans') AND grantee = 'ava_readonly';
  IF n <> 0 THEN RAISE EXCEPTION 'ava_readonly has a grant'; END IF;
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT count(*) AS suggestion_rows FROM public.ava_inbox_suggestions;          -- expect 0 (or what Ava has saved since)
SELECT key FROM public.migration_markers WHERE key = '0137_ava_inbox_suggestions'; -- expect 1 row
SELECT key, enabled, updated_by_name FROM public.feature_switches
 WHERE key IN ('codex_links', 'codex_m365', 'ava_taint_record') ORDER BY key;  -- expect 3 rows, enabled true
