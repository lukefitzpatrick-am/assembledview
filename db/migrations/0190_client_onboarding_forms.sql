-- 0190_client_onboarding_forms (client onboarding form; Luke 21 Dec 2026, Q890 to Q897)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-21_0190_client_onboarding_forms_SUPABASE.sql.
-- Safe before the code: one new table, nothing existing changes.
--   client_onboarding_forms   one row per client: the onboarding form answers that have no
--                             client column (trading name, ACN, entity type, signatory,
--                             purchase orders, invoice notes, directors, years trading,
--                             expected media spend). A person saves them; a later save merges.
-- RLS on, no policies, no ava grant. Marker 0190_client_onboarding_forms. Needs 0168.
-- Mirror: db/schema/clientOnboarding.ts, snapshot db/drizzle/0092.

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
    'Client onboarding form answers with no client column (trading name, signatory, credit insurance details). Staff only.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0190_client_onboarding_forms', 'client_onboarding_forms. RLS on, no ava grant.');
END
$$;
