-- Migration 0188: clients.keyphone and clients.billingphone become text
-- AUTHOR ONLY. NOT APPLIED. Apply via the Supabase SQL Editor. Do not drizzle-kit migrate.
-- Why: both were bigint (from the Xano port). A phone typed with + or spaces
-- ("+61 477 011 082", Humanforce, 21 Dec) failed the whole client save, and every
-- stored number had lost its leading 0. Text keeps what is typed.
-- Data: 0 becomes null; 9 digits starting 2/3/4/7/8 get the 0 back; 11 digits
-- starting 61 get a +; anything else (1300/1800) is kept. Live 21 Dec: 91 numbers.
-- Order: safe before or after the code. Mirrors db/schema/ported.ts, snapshot db/drizzle/0090.
-- Idempotent: migration_markers guard.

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
