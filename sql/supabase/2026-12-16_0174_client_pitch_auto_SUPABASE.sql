-- 0174_client_pitch_auto: checklist item 1.16 (pitch files copied) ticks itself.
-- Paste into the Supabase SQL editor and run. Safe to run twice. The grid at the end should be all true.
UPDATE public.client_onboarding_template_items SET auto_rule = 'pitch'
 WHERE item_key = '1.16' AND auto_rule IS NULL;

SELECT 'item 1.16 ticks itself (full template)' AS check_name,
       (SELECT count(*) FROM public.client_onboarding_template_items WHERE item_key = '1.16' AND auto_rule = 'pitch') = 1 AS ok;

-- UNDO:
-- UPDATE public.client_onboarding_template_items SET auto_rule = NULL WHERE item_key = '1.16' AND auto_rule = 'pitch';
