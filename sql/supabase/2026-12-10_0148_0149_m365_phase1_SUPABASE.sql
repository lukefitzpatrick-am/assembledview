-- 0148 + 0149: run file for Luke (Microsoft 365 phase 1, create a campaign).
-- Paste the whole file into the Supabase SQL Editor once and press Run.
-- Same DDL as db/migrations/0148_m365_folder_templates.sql and 0149_m365_links_status.sql.
--
-- What it does
--   0148 adds public.m365_folder_templates: the folder list AV makes in a new
--        campaign channel, seeded with the 13 folders every campaign has today
--        (01. Brief to 13. Advertising Associates).
--   0149 adds status, last_error and updated_at to public.m365_links (existing
--        rows become ready) and lets linked_by say 'created'.
--   Needs 0143 (already run). Changes no existing data except setting status = ready.
--   Safe to run before the code is applied. Running it twice does nothing the second time.
--
-- What you see
--   One grid of checks. Every row should say ok = true.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0148_m365_folder_templates') THEN
    RAISE NOTICE '0148 already applied - no-op';
    RETURN;
  END IF;
  IF to_regclass('public.m365_folder_templates') IS NOT NULL THEN
    RAISE EXCEPTION 'public.m365_folder_templates already exists without the 0148 marker; stop and ask before going on';
  END IF;

  CREATE TABLE public.m365_folder_templates (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind             text NOT NULL,
    folders          text[] NOT NULL,
    created_by_email text NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT m365_folder_templates_kind_check CHECK (kind IN ('campaign')),
    CONSTRAINT m365_folder_templates_folders_check CHECK (cardinality(folders) BETWEEN 1 AND 40)
  );
  CREATE INDEX m365_folder_templates_kind_idx ON public.m365_folder_templates (kind, id DESC NULLS LAST);
  ALTER TABLE public.m365_folder_templates ENABLE ROW LEVEL SECURITY;
  COMMENT ON TABLE public.m365_folder_templates IS
    'Folders AV makes in a new campaign channel folder. Newest row per kind is in use; older rows are history. Staff only.';

  INSERT INTO public.m365_folder_templates (kind, folders, created_by_email) VALUES (
    'campaign',
    ARRAY['01. Brief', '02. Planning & KPIs', '03. Media Briefs', '04. Media Responses', '05. Campaign Presentations',
          '06. Media Plan Archive', '07. MBA & PO', '08. Confirms & IOs', '09. POPs & Screenshots', '10. Reporting',
          '11. Campaign Finance', '12. Creative', '13. Advertising Associates'],
    'seed@0148'
  );

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0148_m365_folder_templates', 'm365_folder_templates, seeded with the 13 campaign folders. RLS on, no ava grant.');
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0149_m365_links_status') THEN
    RAISE NOTICE '0149 already applied - no-op';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0143_m365_links') THEN
    RAISE EXCEPTION 'Run 0143 (m365_links) first';
  END IF;

  ALTER TABLE public.m365_links ADD COLUMN status text NOT NULL DEFAULT 'ready';
  ALTER TABLE public.m365_links ADD COLUMN last_error text;
  ALTER TABLE public.m365_links ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
  ALTER TABLE public.m365_links ADD CONSTRAINT m365_links_status_check CHECK (status IN ('ready', 'pending', 'failed'));
  ALTER TABLE public.m365_links DROP CONSTRAINT m365_links_linked_by_check;
  ALTER TABLE public.m365_links ADD CONSTRAINT m365_links_linked_by_check CHECK (linked_by IN ('matched', 'person', 'created'));

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0149_m365_links_status', 'm365_links: status, last_error, updated_at; linked_by created.');
END
$$;

-- ===================== CHECKS (one grid, every ok should be true) =====================
SELECT 'marker 0148 present' AS check_name,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0148_m365_folder_templates')::text AS found, '1' AS expected,
       (SELECT count(*) FROM public.migration_markers WHERE key = '0148_m365_folder_templates') = 1 AS ok
UNION ALL
SELECT 'campaign template has 13 folders',
       (SELECT cardinality(folders) FROM public.m365_folder_templates WHERE kind = 'campaign' ORDER BY id DESC LIMIT 1)::text, '13',
       (SELECT cardinality(folders) FROM public.m365_folder_templates WHERE kind = 'campaign' ORDER BY id DESC LIMIT 1) = 13
UNION ALL
SELECT 'templates: row level security on',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.m365_folder_templates'::regclass)::text, 'true',
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.m365_folder_templates'::regclass)
UNION ALL
SELECT 'templates: no ava_readonly grant',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'm365_folder_templates')::text, '0',
       (SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'ava_readonly' AND table_name = 'm365_folder_templates') = 0
UNION ALL
SELECT 'marker 0149 present',
       (SELECT count(*) FROM public.migration_markers WHERE key = '0149_m365_links_status')::text, '1',
       (SELECT count(*) FROM public.migration_markers WHERE key = '0149_m365_links_status') = 1
UNION ALL
SELECT 'links: status, last_error, updated_at added',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'm365_links' AND column_name IN ('status', 'last_error', 'updated_at'))::text, '3',
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'm365_links' AND column_name IN ('status', 'last_error', 'updated_at')) = 3
UNION ALL
SELECT 'links: every existing row is ready',
       (SELECT count(*) FROM public.m365_links WHERE status <> 'ready')::text, '0',
       (SELECT count(*) FROM public.m365_links WHERE status <> 'ready') = 0
UNION ALL
SELECT 'links: linked_by allows created',
       (SELECT count(*) FROM pg_constraint WHERE conname = 'm365_links_linked_by_check' AND pg_get_constraintdef(oid) LIKE '%created%')::text, '1',
       (SELECT count(*) FROM pg_constraint WHERE conname = 'm365_links_linked_by_check' AND pg_get_constraintdef(oid) LIKE '%created%') = 1;
