-- 0133_codex_phase4: guarded run file for Luke.
-- Supabase project slpdibnxtpdlttbbczvg. Luke runs this by hand in the SQL Editor.
-- Same DDL as db/migrations/0133_codex_phase4.sql (the repo copy, AUTHOR ONLY).
-- Needs 0129_codex_notes first.
--
-- What it does
--   Adds three full-text indexes for Codex search (note versions, decisions,
--   thread messages), two empty tables (codex_ava_usage, codex_briefs) with
--   RLS on, no policies and no ava_readonly grant, lets a Codex notification
--   point at a brief (the CHECK on codex_notifications gains 'brief'), and
--   writes the marker 0133_codex_phase4. Changes no existing row. Until this
--   runs the switches codex_search_all, codex_ava_drafts and codex_routines
--   read off and can't be turned on.
--
-- Order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if 0129 is missing or 0133
--      already ran, and rolls back if any AFTER check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== 1. BEFORE (read only) =====================
SELECT count(*) AS marker_0129 FROM public.migration_markers
 WHERE key = '0129_codex_notes';                                           -- expect 1
SELECT count(*) AS marker_0133 FROM public.migration_markers
 WHERE key = '0133_codex_phase4';                                          -- expect 0
SELECT to_regclass('public.codex_ava_usage') AS codex_ava_usage,
       to_regclass('public.codex_briefs') AS codex_briefs;                 -- expect NULL, NULL

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  n_idx    integer;
  n_rls    integer;
  n_grant  integer;
  n_marker integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0133_codex_phase4') THEN
    RAISE EXCEPTION '0133 already applied - nothing done';
  END IF;
  IF to_regclass('public.codex_ava_usage') IS NOT NULL OR to_regclass('public.codex_briefs') IS NOT NULL THEN
    RAISE EXCEPTION 'a phase 4 table already exists - nothing done';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0129_codex_notes') THEN
    RAISE EXCEPTION '0129_codex_notes must run before 0133';
  END IF;

  CREATE INDEX IF NOT EXISTS idx_codex_note_versions_fts
    ON public.codex_note_versions USING gin (to_tsvector('english'::regconfig, title || ' ' || body));
  CREATE INDEX IF NOT EXISTS idx_codex_decisions_fts
    ON public.codex_decisions USING gin (to_tsvector('english'::regconfig, question || ' ' || choice || ' ' || coalesce(rationale, '')));
  CREATE INDEX IF NOT EXISTS idx_codex_thread_messages_fts
    ON public.codex_thread_messages USING gin (to_tsvector('english'::regconfig, body));

  CREATE TABLE IF NOT EXISTS public.codex_ava_usage (
    id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind                text NOT NULL,
    actor_email         text,
    ref                 text NOT NULL,
    model               text NOT NULL,
    input_tokens        integer NOT NULL DEFAULT 0,
    output_tokens       integer NOT NULL DEFAULT 0,
    cache_write_tokens  integer NOT NULL DEFAULT 0,
    cache_read_tokens   integer NOT NULL DEFAULT 0,
    cost_micro_usd      bigint NOT NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_ava_usage_kind_check CHECK (kind IN ('draft', 'brief')),
    CONSTRAINT codex_ava_usage_ref_check CHECK (length(ref) BETWEEN 1 AND 100),
    CONSTRAINT codex_ava_usage_cost_check CHECK (cost_micro_usd >= 0)
  );
  CREATE INDEX IF NOT EXISTS idx_codex_ava_usage_created ON public.codex_ava_usage (created_at);

  CREATE TABLE IF NOT EXISTS public.codex_briefs (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope_kind  text NOT NULL,
    scope_ref   text NOT NULL,
    week_of     date NOT NULL,
    body        text NOT NULL,
    summary     text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_briefs_scope_check CHECK (scope_kind = 'client' AND scope_ref ~ '^[1-9][0-9]{0,18}$'),
    CONSTRAINT codex_briefs_body_check CHECK (length(body) BETWEEN 1 AND 20000),
    CONSTRAINT codex_briefs_summary_check CHECK (summary IS NULL OR length(summary) <= 2000),
    CONSTRAINT codex_briefs_week_unique UNIQUE (scope_kind, scope_ref, week_of)
  );

  ALTER TABLE public.codex_notifications DROP CONSTRAINT codex_notifications_target_check;
  ALTER TABLE public.codex_notifications ADD CONSTRAINT codex_notifications_target_check CHECK (
    (target_kind IS NULL AND target_ref IS NULL)
    OR (target_kind IN ('note', 'thread', 'brief') AND target_ref IS NOT NULL AND length(target_ref) BETWEEN 1 AND 100));

  COMMENT ON TABLE public.codex_ava_usage IS 'Codex phase 4: one row per AVA draft or brief call, tokens and cost, for the monthly cap.';
  COMMENT ON TABLE public.codex_briefs IS 'Codex phase 4: the Monday client brief, one per client per week.';

  ALTER TABLE public.codex_ava_usage ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.codex_briefs ENABLE ROW LEVEL SECURITY;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0133_codex_phase4', 'Codex phase 4: search GIN indexes on note versions, decisions, thread messages; codex_ava_usage; codex_briefs; brief notification target. Empty, RLS on, no policies, no ava grant.');
  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_idx FROM pg_indexes WHERE schemaname = 'public'
   AND indexname IN ('idx_codex_note_versions_fts', 'idx_codex_decisions_fts', 'idx_codex_thread_messages_fts');
  IF n_idx <> 3 THEN RAISE EXCEPTION 'expected 3 search indexes, found %', n_idx; END IF;
  SELECT count(*) INTO n_rls FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relname IN ('codex_ava_usage', 'codex_briefs') AND c.relrowsecurity;
  IF n_rls <> 2 THEN RAISE EXCEPTION 'RLS is not on for both tables (%)', n_rls; END IF;
  SELECT count(*) INTO n_grant FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name IN ('codex_ava_usage', 'codex_briefs') AND grantee = 'ava_readonly';
  IF n_grant <> 0 THEN RAISE EXCEPTION 'ava_readonly has a grant on a phase 4 table'; END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0133_codex_phase4';
  IF n_marker <> 1 THEN RAISE EXCEPTION 'marker missing'; END IF;
END
$$;


-- ===================== 3. AFTER (read only) =====================
SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
   AND indexname IN ('idx_codex_note_versions_fts', 'idx_codex_decisions_fts', 'idx_codex_thread_messages_fts')
 ORDER BY 1;                                                               -- expect 3 rows
SELECT (SELECT count(*) FROM public.codex_ava_usage) AS usage_rows,
       (SELECT count(*) FROM public.codex_briefs) AS brief_rows;           -- expect 0, 0
SELECT count(*) AS policies FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('codex_ava_usage', 'codex_briefs'); -- expect 0
SELECT key FROM public.migration_markers WHERE key = '0133_codex_phase4';  -- expect 1 row
