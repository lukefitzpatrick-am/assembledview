/** Codex phase 4: one `codex_ava_usage` row per AVA call (P4-D6). */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { avaCostMicroUsd, type AvaUsage } from "@/lib/codex/avaSpend"

type Executor = { execute: (q: ReturnType<typeof sql>) => Promise<unknown> }

export async function recordAvaUsage(
  entry: { kind: "draft" | "brief"; actorEmail: string | null; ref: string; model: string; usage: AvaUsage },
  database: Executor = getDb() as unknown as Executor,
): Promise<number> {
  const cost = avaCostMicroUsd(entry.usage)
  await database.execute(sql`
    INSERT INTO public.codex_ava_usage (kind, actor_email, ref, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, cost_micro_usd)
    VALUES (${entry.kind}, ${entry.actorEmail}, ${entry.ref.slice(0, 100)}, ${entry.model.slice(0, 100) || "unknown"}, ${entry.usage.inputTokens}, ${entry.usage.outputTokens},
            ${entry.usage.cacheCreationInputTokens}, ${entry.usage.cacheReadInputTokens}, ${cost})`)
  return cost
}
