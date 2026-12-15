-- 0173 Codex: task hours per week on the team list. Supabase SQL Editor: paste this whole file and press Run once.
-- Safe to run twice: the second run does nothing. Safe before the code is live.
-- The last result is one row of checks: every column should say true.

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

SELECT
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0173_team_task_hours') AS marker_set,
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'team_members' AND column_name = 'task_hours_per_week'
  ) AS column_added,
  (SELECT count(*) = count(task_hours_per_week) FROM public.team_members) AS every_person_has_hours;
