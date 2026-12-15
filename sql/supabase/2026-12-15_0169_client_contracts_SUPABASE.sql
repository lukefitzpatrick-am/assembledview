-- 0169: client contracts (CC4). Paste the whole file into the Supabase SQL editor and press Run.
-- Needs 0168 (already live). Safe to run before the code is live, and safe to run twice (it checks its marker first).
-- Adds one table (RLS on) and makes checklist items 1.10 and 1.11 tick themselves. Changes no existing column.
-- The last statement returns one grid of checks: every row should say true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0169_client_contracts') THEN
    RAISE NOTICE '0169 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0168_client_onboarding') THEN
    RAISE EXCEPTION '0169 needs 0168 (client onboarding) first';
  END IF;
  IF to_regclass('public.client_contract_files') IS NOT NULL THEN
    RAISE EXCEPTION 'client_contract_files already exists without the 0169 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.client_contract_files (
    id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id      bigint NOT NULL REFERENCES public.clients (id),
    kind           text NOT NULL,
    document       text NOT NULL,
    file_name      text,
    blob_pathname  text,
    size_bytes     integer,
    reason         text,
    filled         jsonb,
    left_unfilled  text[] NOT NULL DEFAULT '{}',
    signed_on      date,
    signed_by      text,
    created_by     text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    archived_by    text,
    archived_at    timestamptz,
    CONSTRAINT client_contract_files_kind_check CHECK (kind IN ('draft', 'signed', 'override')),
    CONSTRAINT client_contract_files_document_check CHECK (document IN ('agreement', 'terms', 'appointment')),
    CONSTRAINT client_contract_files_file_check CHECK (kind = 'override' OR (file_name IS NOT NULL AND blob_pathname IS NOT NULL AND size_bytes IS NOT NULL)),
    CONSTRAINT client_contract_files_signed_check CHECK (kind <> 'signed' OR signed_on IS NOT NULL),
    CONSTRAINT client_contract_files_override_check CHECK (kind <> 'override' OR reason IS NOT NULL)
  );
  CREATE INDEX client_contract_files_client_idx ON public.client_contract_files (client_id);
  ALTER TABLE public.client_contract_files ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.client_contract_files IS
    'Contract drafts AV made, signed copies uploaded, and Start without signed contract (kind override, with reason) during client set-up (CC4). Files are private Blob objects. Archived, never deleted. Staff only.';

  UPDATE public.client_onboarding_template_items SET auto_rule = 'contract_made'
   WHERE item_key = '1.10' AND auto_rule IS NULL;
  UPDATE public.client_onboarding_template_items SET auto_rule = 'contract_signed'
   WHERE item_key = '1.11' AND auto_rule IS NULL;

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0169_client_contracts', 'client_contract_files, items 1.10 and 1.11 auto. RLS on, no ava grant.');
END
$$;

SELECT 'marker 0169 recorded' AS check_name,
       EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0169_client_contracts') AS ok
UNION ALL
SELECT 'client_contract_files has RLS on',
       COALESCE((SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.client_contract_files')), false)
UNION ALL
SELECT 'items 1.10 tick themselves (full and light)',
       (SELECT count(*) FROM public.client_onboarding_template_items WHERE item_key = '1.10' AND auto_rule = 'contract_made') = 2
UNION ALL
SELECT 'items 1.11 tick themselves (full and light)',
       (SELECT count(*) FROM public.client_onboarding_template_items WHERE item_key = '1.11' AND auto_rule = 'contract_signed') = 2;

-- UNDO (only before anyone makes a contract draft):
-- DROP TABLE public.client_contract_files;
-- UPDATE public.client_onboarding_template_items SET auto_rule = NULL WHERE item_key IN ('1.10', '1.11') AND auto_rule IN ('contract_made', 'contract_signed');
-- DELETE FROM public.migration_markers WHERE key = '0169_client_contracts';
