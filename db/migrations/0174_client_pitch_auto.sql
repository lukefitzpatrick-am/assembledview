-- 0174_client_pitch_auto (client set-up, CC5b; Luke 16 Dec 2026: the Team is made in AV and pitch files pushed across)
-- AUTHOR ONLY. Luke runs sql/supabase/2026-12-16_0174_client_pitch_auto_SUPABASE.sql.
-- Safe before the code: one checklist row gains an auto rule (admins cannot set auto rules, so a NULL
-- rule is always the seed's). Before the CC5b code the rule is unknown and the item stays a hand tick.
--   template item 1.16 "Pitch files copied to 02. Pitch" ticks itself (auto rule pitch) once
--   m365_provisioning_log has a pitch_files_copied success for the client's code
-- No table or column change, so no Drizzle snapshot. Needs 0168.
UPDATE public.client_onboarding_template_items SET auto_rule = 'pitch'
 WHERE item_key = '1.16' AND auto_rule IS NULL;
