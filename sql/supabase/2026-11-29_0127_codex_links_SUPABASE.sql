-- 0127_codex_links: guarded run file for Luke.
-- Supabase project slpdibnxtpdlttbbczvg. Luke runs this by hand in the SQL Editor.
-- Same DDL as db/migrations/0127_codex_links.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Creates public.codex_links (empty, RLS on, no policies, no ava_readonly
--   grant) and writes the marker 0127_codex_links. Touches no existing rows.
--   Until this runs the codex_links switch reads off and can't be turned on;
--   Tasks looks as it does today.
--
-- Order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker or the
--      table already exists, and rolls back if any AFTER check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== 1. BEFORE (read only) =====================
SELECT to_regclass('public.codex_links') AS codex_links;                      -- expect NULL
SELECT count(*) AS marker_rows FROM public.migration_markers
 WHERE key = '0127_codex_links';                                              -- expect 0

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols   integer;
  n_rls    integer;
  n_grant  integer;
  n_marker integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0127_codex_links') THEN
    RAISE EXCEPTION 'marker 0127_codex_links already exists - nothing done';
  END IF;
  IF to_regclass('public.codex_links') IS NOT NULL THEN
    RAISE EXCEPTION 'codex_links already exists - nothing done';
  END IF;

  CREATE TABLE public.codex_links (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    from_kind        text NOT NULL,
    from_id          bigint NOT NULL,
    to_kind          text NOT NULL,
    to_ref           text NOT NULL,
    label            text,
    owner_email      text,
    created_by_email text NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT codex_links_from_kind_check CHECK (from_kind IN ('task', 'note', 'decision', 'thread')),
    CONSTRAINT codex_links_to_kind_check CHECK (to_kind IN (
      'client', 'mba', 'line', 'billing', 'meeting', 'task', 'url',
      'm365_mail', 'm365_message', 'm365_file'
    )),
    CONSTRAINT codex_links_to_ref_check CHECK (length(to_ref) BETWEEN 1 AND 2000),
    CONSTRAINT codex_links_label_check CHECK (label IS NULL OR length(label) <= 300),
    CONSTRAINT codex_links_owner_check CHECK ((to_kind LIKE 'm365\_%') = (owner_email IS NOT NULL)),
    CONSTRAINT codex_links_pair_unique UNIQUE (from_kind, from_id, to_kind, to_ref)
  );
  CREATE INDEX idx_codex_links_target ON public.codex_links (to_kind, to_ref);
  COMMENT ON TABLE public.codex_links IS
    'Codex links (roadmap phase 1): a work item (from_kind/from_id) linked to a client, MBA, plan line, billing record, meeting, item, URL or Microsoft 365 object (to_kind/to_ref). No FK: the server checks the target at write time. m365_* rows carry owner_email.';
  ALTER TABLE public.codex_links ENABLE ROW LEVEL SECURITY;
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0127_codex_links', 'codex_links (Codex phase 1 links). Empty, RLS on, no policies, no ava grant.');

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'codex_links';
  IF n_cols <> 9 THEN RAISE EXCEPTION 'expected 9 columns, found %', n_cols; END IF;
  SELECT count(*) INTO n_rls FROM pg_class
   WHERE oid = 'public.codex_links'::regclass AND relrowsecurity;
  IF n_rls <> 1 THEN RAISE EXCEPTION 'RLS is not on'; END IF;
  SELECT count(*) INTO n_grant FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'codex_links' AND grantee = 'ava_readonly';
  IF n_grant <> 0 THEN RAISE EXCEPTION 'ava_readonly has a grant on codex_links'; END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0127_codex_links';
  IF n_marker <> 1 THEN RAISE EXCEPTION 'marker missing'; END IF;
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT count(*) AS link_rows FROM public.codex_links;                         -- expect 0
SELECT conname FROM pg_constraint
 WHERE conrelid = 'public.codex_links'::regclass ORDER BY conname;            -- expect 7 rows:
  -- codex_links_from_kind_check, codex_links_label_check, codex_links_owner_check,
  -- codex_links_pair_unique, codex_links_pkey, codex_links_to_kind_check, codex_links_to_ref_check
SELECT indexname FROM pg_indexes
 WHERE schemaname = 'public' AND tablename = 'codex_links' ORDER BY indexname; -- expect 3 rows:
  -- codex_links_pair_unique, codex_links_pkey, idx_codex_links_target
SELECT key FROM public.migration_markers WHERE key = '0127_codex_links';      -- expect 1 row
