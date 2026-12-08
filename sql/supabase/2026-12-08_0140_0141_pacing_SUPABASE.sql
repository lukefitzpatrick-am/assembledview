-- 0140 + 0141 pacing: guarded run file for Luke.
-- SAFE TO RUN NOW, before the pacing pack 3 code is live. It only adds two
-- empty tables that nothing reads until the code ships.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0140_pacing_line_actions.sql and
-- db/migrations/0141_pacing_page_opens.sql (the repo copies, AUTHOR ONLY).
--
-- What it does
--   Adds public.pacing_line_actions: Mark as actioned on Pacing Today (Q158).
--     One row per mark: line, issue, who, the day, and the last day it stays
--     off Today. Undo stamps undone_at; rows are never deleted.
--   Adds public.pacing_page_opens: how often each person opens each Pacing
--     page per day (Q161). One row per person, page and day.
--   Both: RLS on, no policies, no ava_readonly grant, so only the app's
--   server connection reads and writes them. Touches no other table.
--   Writes the markers 0140_pacing_line_actions and 0141_pacing_page_opens.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. Each table is skipped if its marker exists, so a
--      second run does nothing. It rolls back everything if any step fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== BEFORE (read only) =====================
SELECT key FROM public.migration_markers WHERE key IN ('0140_pacing_line_actions', '0141_pacing_page_opens');   -- expect 0 rows (1 or 2 is fine: that part is skipped)
SELECT to_regclass('public.pacing_line_actions') AS pacing_line_actions,
       to_regclass('public.pacing_page_opens') AS pacing_page_opens;                                         -- expect null, null
SELECT count(*) AS mba_unique FROM pg_constraint
 WHERE conrelid = 'public.media_plan_masters'::regclass AND contype = 'u'
   AND pg_get_constraintdef(oid) = 'UNIQUE (mba_number)';                                                     -- expect 1

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols integer;
BEGIN
  -- 0140 (skipped when its marker exists)
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0140_pacing_line_actions') THEN
  CREATE TABLE IF NOT EXISTS public.pacing_line_actions (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    mba_number        text NOT NULL,
    line_item_id      text NOT NULL,
    issue_kind        text NOT NULL,
    actioned_by       text NOT NULL,
    actioned_by_name  text,
    note              text,
    actioned_on       date NOT NULL,
    hidden_until      date NOT NULL,
    created_at        timestamptz NOT NULL DEFAULT now(),
    undone_at         timestamptz,
    undone_by         text,
    CONSTRAINT pacing_line_actions_mba_number_media_plan_masters_mba_number_fk FOREIGN KEY (mba_number)
      REFERENCES public.media_plan_masters (mba_number) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT pacing_line_actions_line_item_id_check CHECK (line_item_id = lower(btrim(line_item_id)) AND char_length(line_item_id) BETWEEN 1 AND 200),
    CONSTRAINT pacing_line_actions_issue_kind_check CHECK (issue_kind IN ('behind', 'over_pacing', 'ahead', 'kpi_off', 'no_delivery')),
    CONSTRAINT pacing_line_actions_actioned_by_check CHECK (actioned_by = lower(btrim(actioned_by)) AND char_length(actioned_by) BETWEEN 3 AND 320),
    CONSTRAINT pacing_line_actions_name_check CHECK (actioned_by_name IS NULL OR char_length(actioned_by_name) <= 200),
    CONSTRAINT pacing_line_actions_note_check CHECK (note IS NULL OR char_length(note) <= 500),
    CONSTRAINT pacing_line_actions_dates_check CHECK (hidden_until >= actioned_on)
  );

  CREATE INDEX IF NOT EXISTS pacing_line_actions_hidden_until_idx ON public.pacing_line_actions (hidden_until);

  COMMENT ON TABLE public.pacing_line_actions IS
    'Pacing Today issues marked as actioned (Luke 8 Dec 2026, Q158): hidden for 3 working days with the name shown. Undo stamps undone_at; rows are kept. Staff only.';

  ALTER TABLE public.pacing_line_actions ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0140_pacing_line_actions', 'pacing_line_actions (Mark as actioned on Pacing Today). Empty, RLS on, no ava grant.');

  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'pacing_line_actions';
  IF n_cols <> 12 THEN
    RAISE EXCEPTION 'expected 12 columns on pacing_line_actions, found %', n_cols;
  END IF;
  ELSE
    RAISE NOTICE '0140 already applied - skipped';
  END IF;

  -- 0141 (skipped when its marker exists)
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0141_pacing_page_opens') THEN
  CREATE TABLE IF NOT EXISTS public.pacing_page_opens (
    email           text NOT NULL,
    page            text NOT NULL,
    day             date NOT NULL,
    opens           integer NOT NULL DEFAULT 1,
    last_opened_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT pacing_page_opens_pkey PRIMARY KEY (email, page, day),
    CONSTRAINT pacing_page_opens_email_check CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 320),
    CONSTRAINT pacing_page_opens_page_check CHECK (page IN ('today', 'lines', 'line', 'campaigns', 'data-issues', 'relabels')),
    CONSTRAINT pacing_page_opens_opens_check CHECK (opens > 0)
  );

  COMMENT ON TABLE public.pacing_page_opens IS
    'Pacing page opens per person, page and Melbourne day (Luke 8 Dec 2026, Q161). Our own count, no outside tracker. Staff only.';

  ALTER TABLE public.pacing_page_opens ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0141_pacing_page_opens', 'pacing_page_opens (Pacing page opens per person per day). Empty, RLS on, no ava grant.');

  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'pacing_page_opens';
  IF n_cols <> 5 THEN
    RAISE EXCEPTION 'expected 5 columns on pacing_page_opens, found %', n_cols;
  END IF;
  ELSE
    RAISE NOTICE '0141 already applied - skipped';
  END IF;
END
$$;

-- ===================== AFTER (read only) =====================
SELECT key FROM public.migration_markers WHERE key IN ('0140_pacing_line_actions', '0141_pacing_page_opens');   -- expect 2 rows
SELECT (SELECT count(*) FROM public.pacing_line_actions) AS actions,
       (SELECT count(*) FROM public.pacing_page_opens) AS opens;                                             -- expect 0, 0
SELECT relname, relrowsecurity FROM pg_class
 WHERE oid IN ('public.pacing_line_actions'::regclass, 'public.pacing_page_opens'::regclass);               -- expect both true
SELECT count(*) AS policies FROM pg_policies WHERE tablename IN ('pacing_line_actions', 'pacing_page_opens');  -- expect 0
SELECT count(*) AS ava_grants FROM information_schema.role_table_grants
 WHERE grantee = 'ava_readonly' AND table_name IN ('pacing_line_actions', 'pacing_page_opens');             -- expect 0

-- ===================== LATER: who uses Pacing (read only, run any time) =====================
-- SELECT email, page, sum(opens) AS opens, count(*) AS days, max(last_opened_at) AS last_open
--   FROM public.pacing_page_opens
--  WHERE day >= current_date - 30
--  GROUP BY email, page
--  ORDER BY email, opens DESC;
