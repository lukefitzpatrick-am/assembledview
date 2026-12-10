-- 0148_m365_folder_templates (phase 1, Luke approved 9 Dec 2026)
-- The folder list AV makes inside a new campaign's channel folder. One row per
-- saved version; the newest row for a kind is the one in use, older rows are the
-- history (who changed it, when). Seeded with the 13 folders every campaign
-- channel has today (checked read-only 10 Dec 2026 on cli-legal legal004).
-- RLS on, no policies, no ava grant. Marker 0148_m365_folder_templates.
-- Mirror: db/schema/m365FolderTemplates.ts, snapshot db/drizzle/0056.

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
