-- Migration 0126: finance_billing_records.approved_lines (the approved line set)
-- AUTHOR ONLY. Apply via Supabase SQL Editor. Do not drizzle-kit migrate.
-- The guarded run file for Luke is sql/supabase/2026-11-29_0126_finance_billing_approved_lines_SUPABASE.sql
-- (same DDL, with BEFORE and AFTER checks). Run that one.
-- Idempotent: migration_markers guard.
--
-- Why: C-403 option A (Luke, 29 Nov 2026, "send the approved"). Approval
-- stores only approved_amount_cents and approved_lines_hash, so Send to
-- accounts builds the CSV and workbook from the plan's lines now. This column
-- keeps the line set the hash is computed from, so the pack can send the
-- approved lines and the approved amount (switch billing_send_approved_lines).
--
-- What it adds: finance_billing_records.approved_lines jsonb NULL, no default.
-- A JSON array of the composed billing lines at approval (BillingLineItem
-- shape). NULL on every existing row: a record approved before this column
-- has no stored lines. No backfill, no rows updated. RLS unchanged, no grant.
-- Approve writes the column only once the marker
-- 0126_finance_billing_approved_lines exists.
--
-- Deploy order (C-76): db/schema/ported.ts mirrors the column, and
-- db.select().from(financeBillingRecords) lists it, so apply this BEFORE
-- deploying the code that carries the mirror.

CREATE TABLE IF NOT EXISTS public.migration_markers (
  key         text primary key,
  applied_at  timestamptz not null default now(),
  note        text
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE key = '0126_finance_billing_approved_lines') THEN
    RAISE NOTICE '0126 already applied - no-op';
    RETURN;
  END IF;

  ALTER TABLE public.finance_billing_records
    ADD COLUMN IF NOT EXISTS approved_lines jsonb;

  COMMENT ON COLUMN public.finance_billing_records.approved_lines IS
    'Billing lines at approval (C-403), the set approved_lines_hash is computed from. NULL: approved before 0126, or never approved.';

  INSERT INTO public.migration_markers (key, note)
  VALUES ('0126_finance_billing_approved_lines', 'finance_billing_records.approved_lines jsonb NULL (C-403). No rows updated.');
END
$$;
