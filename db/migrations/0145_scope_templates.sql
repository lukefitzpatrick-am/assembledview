-- Migration 0145: scope types and templates
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The run file for Luke is sql/supabase/2026-12-09_0145_scope_templates_SUPABASE.sql. Run that one.
-- Idempotent: migration_markers guard. Run it BEFORE the pack 3 code goes live
-- (the code reads the new columns). Needs 0144 first.
--
-- Why (scopes of work pack 3, templates; Luke approved the plan 9 Dec 2026, Q213-220):
--   Every scope gets a type (SEO, AI search, SEO and AI search, Digital Decode,
--   Found or Forgotten, Pilot or Passenger, organic social, influencer
--   management, Other) and a bill shape (retainer, one-off, complimentary,
--   with a "valued at" figure for complimentary work). Each type has a
--   template any admin edits (Q218); every save is kept with who and when.
--
-- What it adds
--   scope_of_work: scope_type, bill_shape, valued_at_cents (all nullable, CHECKed).
--   scope_templates: id, scope_type, body jsonb, approved, created_at, created_by.
--     One row per save, newest per type is current. Append only by trigger.
--     Empty: the app's built-in draft templates apply until an admin saves.
--     RLS on, no policies, no ava_readonly grant.
--   No data changes.
--
-- Mirror: db/schema/ported.ts (scopeOfWork) and db/schema/scopeTemplates.ts,
-- snapshot db/drizzle/0052_scope_templates.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0144_scope_of_work_record_keeping') THEN
    RAISE EXCEPTION 'Run 0144 (scope of work record keeping) first';
  END IF;
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0145_scope_templates') THEN
    RAISE NOTICE '0145 already applied - no-op';
    RETURN;
  END IF;

  -- 1. Type, bill shape and "valued at" on each scope (nullable: old scopes have none).
  ALTER TABLE public.scope_of_work
    ADD COLUMN IF NOT EXISTS scope_type      text,
    ADD COLUMN IF NOT EXISTS bill_shape      text,
    ADD COLUMN IF NOT EXISTS valued_at_cents bigint;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scope_of_work_scope_type_check') THEN
    ALTER TABLE public.scope_of_work ADD CONSTRAINT scope_of_work_scope_type_check CHECK (scope_type IS NULL OR scope_type IN
      ('seo','ai_search','seo_ai_search','digital_decode','found_or_forgotten','pilot_or_passenger','organic_social','influencer','other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scope_of_work_bill_shape_check') THEN
    ALTER TABLE public.scope_of_work ADD CONSTRAINT scope_of_work_bill_shape_check
      CHECK (bill_shape IS NULL OR bill_shape IN ('retainer','one_off','complimentary'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'scope_of_work_valued_at_check') THEN
    ALTER TABLE public.scope_of_work ADD CONSTRAINT scope_of_work_valued_at_check
      CHECK (valued_at_cents IS NULL OR valued_at_cents >= 0);
  END IF;

  -- 2. Templates: one row per save. The newest row per type is the template;
  --    older rows are its history. Append only. Empty: the app's built-in
  --    drafts apply until an admin saves a type.
  CREATE TABLE IF NOT EXISTS public.scope_templates (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope_type  text NOT NULL,
    body        jsonb NOT NULL,
    approved    boolean NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now(),
    created_by  text,
    CONSTRAINT scope_templates_type_check CHECK (scope_type IN
      ('seo','ai_search','seo_ai_search','digital_decode','found_or_forgotten','pilot_or_passenger','organic_social','influencer','other')),
    CONSTRAINT scope_templates_body_check CHECK (jsonb_typeof(body) = 'object')
  );
  CREATE INDEX IF NOT EXISTS scope_templates_type_idx ON public.scope_templates (scope_type, id DESC);
  COMMENT ON TABLE public.scope_templates IS
    'Scope of work templates. One row per save; the newest row per scope_type is current. Append only.';
  ALTER TABLE public.scope_templates ENABLE ROW LEVEL SECURITY;

  CREATE OR REPLACE FUNCTION public.scope_templates_append_only() RETURNS trigger
  LANGUAGE plpgsql SET search_path = '' AS $fn$
  BEGIN
    RAISE EXCEPTION USING
      ERRCODE = 'restrict_violation',
      MESSAGE = 'scope_templates is append only: save a new row instead';
  END
  $fn$;
  DROP TRIGGER IF EXISTS trg_scope_templates_append_only ON public.scope_templates;
  CREATE TRIGGER trg_scope_templates_append_only
    BEFORE UPDATE OR DELETE ON public.scope_templates
    FOR EACH ROW EXECUTE FUNCTION public.scope_templates_append_only();

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0145_scope_templates', 'scope_of_work scope_type, bill_shape, valued_at_cents; scope_templates (append only).');
END
$$;
