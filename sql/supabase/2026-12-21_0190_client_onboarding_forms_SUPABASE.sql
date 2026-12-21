-- 0190 adds one table for the client information form answers that have no client column.
-- Paste all of this into the Supabase SQL editor and press Run. Safe before or after the code.
-- Safe to run twice: the second run changes nothing.
-- The last grid shows 1 row: table_exists true, rls true, marker true.
-- Undo (only if asked): DROP TABLE public.client_onboarding_forms; DELETE FROM public.migration_markers WHERE key = '0190_client_onboarding_forms';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0190_client_onboarding_forms') THEN
    RAISE NOTICE '0190 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0168_client_onboarding') THEN
    RAISE EXCEPTION '0190 needs 0168 (client onboarding) first';
  END IF;
  IF to_regclass('public.client_onboarding_forms') IS NOT NULL THEN
    RAISE EXCEPTION 'client_onboarding_forms already exists without the 0190 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.client_onboarding_forms (
    client_id   bigint PRIMARY KEY REFERENCES public.clients (id),
    answers     jsonb NOT NULL DEFAULT '{}'::jsonb,
    updated_by  text NOT NULL,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT client_onboarding_forms_answers_check CHECK (jsonb_typeof(answers) = 'object')
  );
  ALTER TABLE public.client_onboarding_forms ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.client_onboarding_forms IS
    'Client information form answers with no client column (trading name, signatory, credit insurance details). Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0190_client_onboarding_forms', 'client_onboarding_forms. RLS on, no ava grant.');
END
$$;

SELECT
  to_regclass('public.client_onboarding_forms') IS NOT NULL AS table_exists,
  (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.client_onboarding_forms')) AS rls,
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0190_client_onboarding_forms') AS marker;
