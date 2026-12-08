-- 0132_ava_taint_records: guarded run file for Luke.
-- Supabase project slpdibnxtpdlttbbczvg. Luke runs this by hand in the SQL Editor.
-- Same DDL as db/migrations/0132_ava_taint_records.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Creates public.ava_taint_records (empty, RLS on, no policies, no
--   ava_readonly grant) and writes the marker 0132_ava_taint_records. Touches
--   no existing rows. Until this runs, switch ava_taint_record reads off and
--   can't be turned on; Ava chats work as they do today.
--
-- Order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker or the
--      table already exists, and rolls back if any AFTER check inside fails.
--   3. Run the AFTER block. Check every expected value.

-- ===================== 1. BEFORE (read only) =====================
SELECT to_regclass('public.ava_taint_records') AS ava_taint_records;          -- expect NULL
SELECT count(*) AS marker_rows FROM public.migration_markers
 WHERE key = '0132_ava_taint_records';                                        -- expect 0

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  n_cols   integer;
  n_rls    integer;
  n_grant  integer;
  n_marker integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0132_ava_taint_records') THEN
    RAISE EXCEPTION 'marker 0132_ava_taint_records already exists - nothing done';
  END IF;
  IF to_regclass('public.ava_taint_records') IS NOT NULL THEN
    RAISE EXCEPTION 'ava_taint_records already exists - nothing done';
  END IF;

  CREATE TABLE public.ava_taint_records (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_sub        text NOT NULL,
    conversation_id  text NOT NULL,
    reply_hash       text NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ava_taint_records_owner_check CHECK (length(owner_sub) BETWEEN 1 AND 300),
    CONSTRAINT ava_taint_records_conversation_check CHECK (length(conversation_id) BETWEEN 1 AND 200),
    CONSTRAINT ava_taint_records_hash_check CHECK (reply_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ava_taint_records_reply_unique UNIQUE (owner_sub, conversation_id, reply_hash)
  );
  CREATE INDEX idx_ava_taint_records_hash ON public.ava_taint_records (owner_sub, reply_hash, created_at);
  COMMENT ON TABLE public.ava_taint_records IS
    'AVA taint record (4.1, C-195): one row per Ava reply given in a chat that read captured text. Owner sub, chat id and the SHA-256 of the reply text (no text). The server trusts it over what the browser sends.';
  ALTER TABLE public.ava_taint_records ENABLE ROW LEVEL SECURITY;
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0132_ava_taint_records', 'ava_taint_records (AVA 4.1 server taint record). Empty, RLS on, no policies, no ava grant.');

  -- AFTER checks inside the block: any failure rolls the whole block back.
  SELECT count(*) INTO n_cols FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'ava_taint_records';
  IF n_cols <> 5 THEN RAISE EXCEPTION 'expected 5 columns, found %', n_cols; END IF;
  SELECT count(*) INTO n_rls FROM pg_class
   WHERE oid = 'public.ava_taint_records'::regclass AND relrowsecurity;
  IF n_rls <> 1 THEN RAISE EXCEPTION 'RLS is not on'; END IF;
  SELECT count(*) INTO n_grant FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'ava_taint_records' AND grantee = 'ava_readonly';
  IF n_grant <> 0 THEN RAISE EXCEPTION 'ava_readonly has a grant on ava_taint_records'; END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0132_ava_taint_records';
  IF n_marker <> 1 THEN RAISE EXCEPTION 'marker missing'; END IF;
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT count(*) AS taint_rows FROM public.ava_taint_records;                  -- expect 0
SELECT conname FROM pg_constraint
 WHERE conrelid = 'public.ava_taint_records'::regclass ORDER BY conname;      -- expect 5 rows:
  -- ava_taint_records_conversation_check, ava_taint_records_hash_check,
  -- ava_taint_records_owner_check, ava_taint_records_pkey, ava_taint_records_reply_unique
SELECT indexname FROM pg_indexes
 WHERE schemaname = 'public' AND tablename = 'ava_taint_records' ORDER BY indexname; -- expect 3 rows:
  -- ava_taint_records_pkey, ava_taint_records_reply_unique, idx_ava_taint_records_hash
SELECT key FROM public.migration_markers WHERE key = '0132_ava_taint_records'; -- expect 1 row
