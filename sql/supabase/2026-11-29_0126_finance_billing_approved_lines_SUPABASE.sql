-- 0126_finance_billing_approved_lines: guarded run file for Luke.
-- Luke runs this by hand in the Supabase SQL Editor.
-- Same DDL as db/migrations/0126_finance_billing_approved_lines.sql (the repo copy, AUTHOR ONLY).
--
-- What it does
--   Adds public.finance_billing_records.approved_lines jsonb NULL (no
--   default) and writes the marker 0126_finance_billing_approved_lines
--   (C-403 option A; Luke, 29 Nov 2026). Every existing row reads NULL.
--   Updates no rows. No grant, RLS unchanged.
--   Approve stores the approved line set in it only once the marker exists.
--   Send to accounts reads it only with the switch billing_send_approved_lines
--   on, which can't be turned on until the marker exists.
--
-- Run order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if the marker or the
--      column already exists, and rolls back if any AFTER check inside fails.
--   3. Run the AFTER block. Check every expected value.
--   Apply this before deploying the code that carries the db/schema mirror (C-76).

-- ===================== BEFORE (read only) =====================
SELECT count(*) AS column_rows FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'finance_billing_records'
   AND column_name = 'approved_lines';                                       -- expect 0
SELECT count(*) AS marker_rows FROM public.migration_markers
 WHERE key = '0126_finance_billing_approved_lines';                          -- expect 0
SELECT count(*) AS records FROM public.finance_billing_records;              -- note the number

-- ===================== CHANGE (one DO block) =====================
DO $$
DECLARE
  n_col     integer;
  n_set     bigint;
  n_marker  integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0126_finance_billing_approved_lines') THEN
    RAISE EXCEPTION 'marker 0126_finance_billing_approved_lines already exists - nothing done';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'finance_billing_records'
                AND column_name = 'approved_lines') THEN
    RAISE EXCEPTION 'finance_billing_records.approved_lines already exists - nothing done';
  END IF;

  ALTER TABLE public.finance_billing_records
    ADD COLUMN IF NOT EXISTS approved_lines jsonb;

  COMMENT ON COLUMN public.finance_billing_records.approved_lines IS
    'Billing lines at approval (C-403), the set approved_lines_hash is computed from. NULL: approved before 0126, or never approved.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0126_finance_billing_approved_lines', 'finance_billing_records.approved_lines jsonb NULL (C-403). No rows updated.');

  -- AFTER checks inside the block. Any failure rolls the whole block back.
  SELECT count(*) INTO n_col FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'finance_billing_records'
     AND column_name = 'approved_lines' AND data_type = 'jsonb'
     AND is_nullable = 'YES' AND column_default IS NULL;
  IF n_col <> 1 THEN
    RAISE EXCEPTION 'expected finance_billing_records.approved_lines jsonb null no default, found % matching columns', n_col;
  END IF;
  SELECT count(*) INTO n_set FROM public.finance_billing_records WHERE approved_lines IS NOT NULL;
  IF n_set <> 0 THEN
    RAISE EXCEPTION 'expected no row with approved_lines yet, found %', n_set;
  END IF;
  SELECT count(*) INTO n_marker FROM public.migration_markers WHERE key = '0126_finance_billing_approved_lines';
  IF n_marker <> 1 THEN
    RAISE EXCEPTION 'expected 1 marker row, found %', n_marker;
  END IF;

  RAISE NOTICE '0126_finance_billing_approved_lines applied: column added (every row NULL), marker written.';
END
$$;

-- ===================== AFTER (read only) =====================
SELECT column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'finance_billing_records'
   AND column_name = 'approved_lines';                 -- expect 1 row: jsonb, YES, null
SELECT count(*) FILTER (WHERE approved_lines IS NOT NULL) AS with_lines,
       count(*) AS records
  FROM public.finance_billing_records;                 -- expect with_lines 0, records = BEFORE
SELECT key FROM public.migration_markers
 WHERE key = '0126_finance_billing_approved_lines';    -- expect 1 row
