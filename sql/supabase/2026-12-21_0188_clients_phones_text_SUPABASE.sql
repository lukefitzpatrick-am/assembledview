-- 0188 stores client phone numbers as text, so "+61 477 011 082" saves, and puts back the leading 0 lost on old numbers.
-- Paste all of this into the Supabase SQL editor and press Run. Run it after the code is live (it is also safe before).
-- Safe to run twice: the second run changes nothing.
-- The last grid shows 1 row: keyphone text, billingphone text, marker true, zero_left 0, missing_0 0.
-- Undo: not needed and not automatic (it would drop the leading 0s again). Ask Claude if you want it reversed.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0188_clients_phones_text') THEN
    RAISE NOTICE '0188 already applied. Nothing changed.';
    RETURN;
  END IF;

  -- 9 digits starting 2, 3, 4, 7 or 8 lost a leading 0 (0416 154 429 was stored as 416154429).
  -- 11 digits starting 61 lost a leading +. 0 was a blank placeholder. Anything else is kept as is.
  ALTER TABLE public.clients
    ALTER COLUMN keyphone TYPE text USING (
      CASE
        WHEN keyphone IS NULL OR keyphone = 0 THEN NULL
        WHEN length(keyphone::text) = 9 AND left(keyphone::text, 1) IN ('2', '3', '4', '7', '8') THEN '0' || keyphone::text
        WHEN length(keyphone::text) = 11 AND left(keyphone::text, 2) = '61' THEN '+' || keyphone::text
        ELSE keyphone::text
      END
    ),
    ALTER COLUMN billingphone TYPE text USING (
      CASE
        WHEN billingphone IS NULL OR billingphone = 0 THEN NULL
        WHEN length(billingphone::text) = 9 AND left(billingphone::text, 1) IN ('2', '3', '4', '7', '8') THEN '0' || billingphone::text
        WHEN length(billingphone::text) = 11 AND left(billingphone::text, 2) = '61' THEN '+' || billingphone::text
        ELSE billingphone::text
      END
    );

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0188_clients_phones_text', 'clients keyphone and billingphone bigint to text, leading 0 and + restored, 0 to null');
END
$mig$;

SELECT
  (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'keyphone') AS keyphone,
  (SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'billingphone') AS billingphone,
  EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0188_clients_phones_text') AS marker,
  (SELECT count(*) FROM public.clients WHERE keyphone = '0' OR billingphone = '0') AS zero_left,
  (SELECT count(*) FROM public.clients WHERE keyphone ~ '^[2-478][0-9]{8}$' OR billingphone ~ '^[2-478][0-9]{8}$') AS missing_0;
