-- 0124 relabel log alias_save (S5b Q2 A, C-431). Supabase SQL Editor.
-- 1. Run BEFORE and check each value. 2. Run the DO block. 3. Run AFTER.

-- ===================== 1. BEFORE (read only) =====================
SELECT pg_get_constraintdef(oid) FROM pg_constraint
 WHERE conrelid = 'public.delivery_relabel_log'::regclass AND conname = 'delivery_relabel_log_action_chk';
                                         -- expect preview, apply, warn_ack, block, revert
SELECT count(*) AS marker_rows FROM public.migration_markers WHERE key = '0124_relabel_log_alias_save'; -- expect 0
SELECT action, count(*) FROM public.delivery_relabel_log GROUP BY 1 ORDER BY 1; -- note it

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  def text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0124_relabel_log_alias_save') THEN
    RAISE EXCEPTION 'marker 0124_relabel_log_alias_save already exists - nothing done';
  END IF;
  ALTER TABLE public.delivery_relabel_log DROP CONSTRAINT IF EXISTS delivery_relabel_log_action_chk;
  ALTER TABLE public.delivery_relabel_log ADD CONSTRAINT delivery_relabel_log_action_chk
    CHECK (action IN ('preview', 'apply', 'warn_ack', 'block', 'revert', 'alias_save'));
  INSERT INTO public.migration_markers (key, note)
  VALUES ('0124_relabel_log_alias_save', 'delivery_relabel_log action alias_save (S5b Q2, C-431).');
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
   WHERE conrelid = 'public.delivery_relabel_log'::regclass AND conname = 'delivery_relabel_log_action_chk';
  IF def IS NULL OR position('alias_save' IN def) = 0 THEN
    RAISE EXCEPTION 'delivery_relabel_log_action_chk does not allow alias_save: %', def;
  END IF;
  RAISE NOTICE '0124 applied: alias_save allowed, marker written.';
END
$$;

-- ===================== 3. AFTER (read only) =====================
SELECT pg_get_constraintdef(oid) FROM pg_constraint
 WHERE conrelid = 'public.delivery_relabel_log'::regclass AND conname = 'delivery_relabel_log_action_chk';
SELECT action, count(*) FROM public.delivery_relabel_log GROUP BY 1 ORDER BY 1; -- same as BEFORE

-- ===================== Rollback (only if you must undo) =====================
-- BEGIN;
-- DELETE FROM public.delivery_relabel_log WHERE action = 'alias_save';
-- ALTER TABLE public.delivery_relabel_log DROP CONSTRAINT delivery_relabel_log_action_chk;
-- ALTER TABLE public.delivery_relabel_log ADD CONSTRAINT delivery_relabel_log_action_chk
--   CHECK (action IN ('preview', 'apply', 'warn_ack', 'block', 'revert'));
-- DELETE FROM public.migration_markers WHERE key = '0124_relabel_log_alias_save';
-- COMMIT;
