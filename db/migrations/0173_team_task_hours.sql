-- 0173_team_task_hours (Codex agency summary, Luke Q675, 16 Dec 2026)
-- AUTHOR ONLY. team_members.task_hours_per_week: hours a week a person has for tasks,
-- default 30. The Codex agency summary shows each person's estimated hours against it.
-- No row changes beyond the default. Marker 0173_team_task_hours.
-- Mirror: db/schema/codex.ts teamMembers.taskHoursPerWeek, snapshot db/drizzle/0077.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0173_team_task_hours') THEN
    RAISE NOTICE '0173 already applied - no-op';
    RETURN;
  END IF;

  ALTER TABLE public.team_members
    ADD COLUMN IF NOT EXISTS task_hours_per_week numeric(4, 1) NOT NULL DEFAULT 30;

  COMMENT ON COLUMN public.team_members.task_hours_per_week IS
    'Hours a week this person has for tasks (Q675). Codex agency summary shows estimated task hours against it.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0173_team_task_hours', 'team_members.task_hours_per_week, default 30 (Q675).');
END
$$;
