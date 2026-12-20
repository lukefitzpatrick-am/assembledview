/**
 * Codex phase 4 AVA spend (P4-D6): A$150 a Melbourne calendar month across
 * Ask AVA drafts and Monday brief summaries, counted in `codex_ava_usage`
 * (migration 0133). A Codex read module (C-200): pure cost maths and one
 * select; the insert is `avaUsageRepo.ts` inside the Tasks zone.
 *
 * Prices are Anthropic's list prices in US dollars per million tokens. An
 * Every model is priced as Opus (the dearest in use; AVA runs on it), so the cap errs early.
 * The Australian dollar rate is a fixed assumption, not a live rate.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { isMarkerApplied } from "@/lib/db/markers"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"
import { round2 } from "@/lib/money"

export const CODEX_AVA_MONTHLY_CAP_AUD = 150
/** Assumed AUD per USD. Change here if the rate moves a lot. */
export const CODEX_AUD_PER_USD = 1.55
const CODEX_PHASE4_MARKER = "0133_codex_phase4"

type Price = { input: number; output: number; cacheWrite: number; cacheRead: number }
const OPUS: Price = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 }

export type AvaUsage = { inputTokens: number; outputTokens: number; cacheCreationInputTokens: number; cacheReadInputTokens: number }

/** Cost of one call in micro US dollars (integer, rounded up). */
export function avaCostMicroUsd(usage: AvaUsage): number {

  const micro = usage.inputTokens * OPUS.input + usage.outputTokens * OPUS.output + usage.cacheCreationInputTokens * OPUS.cacheWrite + usage.cacheReadInputTokens * OPUS.cacheRead
  return Math.ceil(micro)
}

export function microUsdToAud(micro: number): number {
  return (micro / 1_000_000) * CODEX_AUD_PER_USD
}

export type CodexAvaSpend = { spent_aud: number; cap_aud: number; reached: boolean }

/** This Melbourne month's spend. Null before migration 0133 (nothing to count). */
export async function readCodexAvaSpend(database: Db = getDb()): Promise<CodexAvaSpend | null> {
  if (!(await isMarkerApplied(CODEX_PHASE4_MARKER, database))) return null
  const [row] = executeRows(
    await database.execute(sql`
      SELECT coalesce(sum(cost_micro_usd), 0)::bigint AS micro FROM public.codex_ava_usage
       WHERE created_at >= (date_trunc('month', now() AT TIME ZONE ${BUSINESS_TZ}) AT TIME ZONE ${BUSINESS_TZ})`),
  )
  const spent = round2(microUsdToAud(Number(row?.micro ?? 0)))
  return { spent_aud: spent, cap_aud: CODEX_AVA_MONTHLY_CAP_AUD, reached: spent >= CODEX_AVA_MONTHLY_CAP_AUD }
}
