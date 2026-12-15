-- 0169_client_contracts (client set-up contract step, CC4; Luke Q533 to Q537 and Q576, 15 Dec 2026)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-15_0169_client_contracts_SUPABASE.sql.
-- Safe before the code: one new table, and two checklist rows that gain an auto rule (admins
-- cannot set auto rules, so a NULL rule is always the seed's). No existing column changes, so the
-- CC1 to CC3 code keeps working before and after.
--   client_contract_files   drafts AV made (agreement, terms, appointment), signed copies uploaded
--                           (private Blob files), and an admin's "Start without signed contract"
--                           with its reason (kind override, no file); archived, never deleted
--   template items 1.10, 1.11 tick themselves (contract_made, contract_signed)
-- RLS on, no policies, no ava grant. Marker 0169_client_contracts. Needs 0168.
-- Mirror: db/schema/clientOnboarding.ts, snapshot db/drizzle/0076.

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
