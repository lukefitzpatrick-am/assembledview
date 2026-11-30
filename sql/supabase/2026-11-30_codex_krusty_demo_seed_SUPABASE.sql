-- Codex training seed: Krusty Krab demo client (Codex phase 5, P5-D3).
-- Supabase project slpdibnxtpdlttbbczvg. Luke runs this by hand in the SQL Editor.
-- Not a migration: data only, for training screenshots and the pilot demo.
-- Needs 0129_codex_notes first.
--
-- What it does
--   Adds to client 53 Krusty Krab (a test client, is_test_client true) and its
--   plans krusty001..krusty003: 6 tasks, 2 notes, 2 decisions (one superseding
--   the other) and 4 thread messages, all written by the made-up author
--   demo@krustykrab.example. No real person is named, mentioned, assigned or
--   notified, and nobody follows the thread. Writes the marker
--   seed_codex_krusty_demo so it can run only once.
--
-- Can it be undone?
--   Tasks, notes and thread messages: yes (block 4). Decisions: no. Codex never
--   deletes a decision (a trigger refuses it), so the two demo decisions stay on
--   Krusty Krab. They are clearly marked as demo text.
--
-- Order
--   1. Run the BEFORE block. Check every expected value.
--   2. Run the DO block. It refuses (nothing done) if client 53 is not the
--      Krusty Krab test client, its three plans are not there, 0129 is
--      missing, or the seed already ran.
--   3. Run the AFTER block. Check every expected value.

-- ===================== 1. BEFORE (read only) =====================
SELECT id, mp_client_name, is_test_client FROM public.clients WHERE id = 53;  -- expect 53, Krusty Krab, true
SELECT count(*) AS marker_0129 FROM public.migration_markers
 WHERE key = '0129_codex_notes';                                               -- expect 1
SELECT count(*) AS seed_marker FROM public.migration_markers
 WHERE key = 'seed_codex_krusty_demo';                                         -- expect 0
SELECT count(*) AS krusty_plans FROM public.media_plan_masters
 WHERE client_id = 53 AND lower(mba_number) IN ('krusty001', 'krusty002', 'krusty003'); -- expect 3

-- ===================== 2. CHANGE (one DO block) =====================
DO $$
DECLARE
  who     constant text := 'demo@krustykrab.example';
  first_d bigint;
  note1   bigint;
  note2   bigint;
  n       integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.clients WHERE id = 53 AND mp_client_name = 'Krusty Krab' AND is_test_client IS TRUE) THEN
    RAISE EXCEPTION 'client 53 is not the Krusty Krab test client - nothing done';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0129_codex_notes') THEN
    RAISE EXCEPTION '0129_codex_notes must run first - nothing done';
  END IF;
  IF (SELECT count(*) FROM public.media_plan_masters
       WHERE client_id = 53 AND lower(mba_number) IN ('krusty001', 'krusty002', 'krusty003')) <> 3 THEN
    RAISE EXCEPTION 'Krusty Krab plans krusty001 to krusty003 are not all on client 53 - nothing done';
  END IF;
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = 'seed_codex_krusty_demo') THEN
    RAISE EXCEPTION 'the Krusty Krab demo seed already ran - nothing done';
  END IF;

  -- Tasks: unassigned, so trainees assign them. Due dates relative to today.
  INSERT INTO public.tasks (client_id, mba_number, title, description, status, priority, due_date, created_by_email)
  VALUES
    (53, 'krusty003', 'Send the Krabby Patty summer brief to the team', 'Demo task. Attach the brief and tag the planner.', 'todo', 'high', now() + interval '1 day', who),
    (53, 'krusty003', 'Confirm radio spots with the publisher', 'Demo task. Check the schedule matches the plan.', 'in_progress', 'normal', now() + interval '3 days', who),
    (53, 'krusty003', 'Chase creative for the bus shelters', 'Demo task. Creative is due before the booking deadline.', 'waiting', 'normal', now() + interval '5 days', who),
    (53, 'krusty002', 'Pull the mid-campaign pacing for the client call', 'Demo task.', 'todo', 'normal', now() + interval '2 days', who),
    (53, 'krusty001', 'Wrap report for the Bikini Bottom launch', 'Demo task.', 'done', 'low', now() - interval '7 days', who),
    (53, NULL, 'Book the quarterly planning session', 'Demo task.', 'backlog', NULL, NULL, who);

  -- Notes: one on the client, one on the current plan.
  INSERT INTO public.codex_notes (scope_kind, scope_ref, title, owner_email)
  VALUES ('client', '53', 'Krusty Krab: how we work (demo)', who) RETURNING id INTO note1;
  INSERT INTO public.codex_note_versions (note_id, version, title, body, saved_by_email)
  VALUES (note1, 1, 'Krusty Krab: how we work (demo)',
    E'Demo note for training.\n\n- Mr Krabs approves every plan over $50k.\n- Reports go out on Mondays.\n- Squidward is the day-to-day contact.', who);
  INSERT INTO public.codex_notes (scope_kind, scope_ref, title, owner_email)
  VALUES ('mba', 'krusty003', 'Summer campaign kickoff (demo)', who) RETURNING id INTO note2;
  INSERT INTO public.codex_note_versions (note_id, version, title, body, saved_by_email)
  VALUES (note2, 1, 'Summer campaign kickoff (demo)',
    E'Demo note for training.\n\n## Goals\n- Grow Krabby Patty sales over summer.\n\n## Next steps\n- Confirm radio and outdoor.\n- Brief creative.', who);

  -- Decisions: the second supersedes the first, so both show and one is in force.
  INSERT INTO public.codex_decisions (scope_kind, scope_ref, question, options, choice, rationale, decided_by_email, decided_on, created_by_email)
  VALUES ('mba', 'krusty003', 'Which radio network runs the summer spots? (demo)', '["Bikini Bottom FM", "Rock Bottom Radio"]'::jsonb,
    'Bikini Bottom FM', 'Demo decision: best reach in the target area.', who, current_date - 14, who)
  RETURNING id INTO first_d;
  INSERT INTO public.codex_decisions (scope_kind, scope_ref, question, options, choice, rationale, decided_by_email, decided_on, supersedes_id, created_by_email)
  VALUES ('mba', 'krusty003', 'Which radio network runs the summer spots? (demo)', '["Bikini Bottom FM", "Rock Bottom Radio"]'::jsonb,
    'Rock Bottom Radio', 'Demo decision: Bikini Bottom FM sold out the breakfast slots.', who, current_date - 3, first_d, who);

  -- Thread: a short conversation on the client.
  INSERT INTO public.codex_thread_messages (scope_kind, scope_ref, body, author_email, author_name, created_at)
  VALUES
    ('client', '53', 'Demo thread. Mr Krabs wants the summer plan by Friday.', who, 'Demo author', now() - interval '3 days'),
    ('client', '53', 'Draft plan is in krusty003. Radio is still open.', who, 'Demo author', now() - interval '2 days'),
    ('client', '53', 'Radio decided: Rock Bottom Radio. See the decision on krusty003.', who, 'Demo author', now() - interval '1 day'),
    ('client', '53', 'Creative for the bus shelters is late. Task added.', who, 'Demo author', now() - interval '2 hours');

  INSERT INTO public.migration_markers (key, note)
  VALUES ('seed_codex_krusty_demo', 'Codex training seed on Krusty Krab (client 53): 6 tasks, 2 notes, 2 decisions, 4 thread messages');

  -- AFTER checks inside the block: any miss rolls everything back.
  SELECT count(*) INTO n FROM public.tasks WHERE client_id = 53 AND created_by_email = who;
  IF n <> 6 THEN RAISE EXCEPTION 'expected 6 demo tasks, found %', n; END IF;
  SELECT count(*) INTO n FROM public.codex_notes WHERE owner_email = who;
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 demo notes, found %', n; END IF;
  SELECT count(*) INTO n FROM public.codex_decisions WHERE created_by_email = who;
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 demo decisions, found %', n; END IF;
  SELECT count(*) INTO n FROM public.codex_thread_messages WHERE author_email = who;
  IF n <> 4 THEN RAISE EXCEPTION 'expected 4 demo thread messages, found %', n; END IF;
END $$;

-- ===================== 3. AFTER (read only) =====================
SELECT count(*) AS demo_tasks FROM public.tasks
 WHERE client_id = 53 AND created_by_email = 'demo@krustykrab.example';        -- expect 6
SELECT count(*) AS demo_notes FROM public.codex_notes
 WHERE owner_email = 'demo@krustykrab.example';                                -- expect 2
SELECT count(*) AS demo_decisions, count(supersedes_id) AS superseding FROM public.codex_decisions
 WHERE created_by_email = 'demo@krustykrab.example';                           -- expect 2, 1
SELECT count(*) AS demo_messages FROM public.codex_thread_messages
 WHERE author_email = 'demo@krustykrab.example';                               -- expect 4
SELECT count(*) AS seed_marker FROM public.migration_markers
 WHERE key = 'seed_codex_krusty_demo';                                         -- expect 1

-- ===================== 4. UNDO (only if asked; not part of the seed) =====================
-- Removes the demo tasks, notes and thread messages. Decisions stay (Codex never
-- deletes one). Note versions stay with their soft-deleted note.
-- UPDATE public.codex_notes SET deleted_at = now() WHERE owner_email = 'demo@krustykrab.example';
-- UPDATE public.codex_thread_messages SET deleted_at = now() WHERE author_email = 'demo@krustykrab.example';
-- DELETE FROM public.tasks WHERE client_id = 53 AND created_by_email = 'demo@krustykrab.example';
-- DELETE FROM public.migration_markers WHERE key = 'seed_codex_krusty_demo';
