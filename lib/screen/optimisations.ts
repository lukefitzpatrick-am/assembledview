/**
 * Wall screen optimisations (D4): every change a person makes in Google Ads
 * or Meta counts once; changes by the platforms, rules and scripts do not.
 * Pure: the import file shape and the 7-day summary the slide shows.
 *
 * The counting happens where the change logs are read. Today that is Claude,
 * through the Google Ads and Meta connectors, and an admin imports the daily
 * counts (Luke, 10 Dec 2026). A later Ava change log reader writes the same
 * rows with source 'ava'; nothing here changes when it does.
 */
import { z } from "zod"

import { addDaysISO } from "@/lib/dates/civil"
import { hasDollarFigure, type ScreenOptimisationPlatform, type ScreenOptimisations } from "@/lib/screen/types"

export const OPTIMISATION_IMPORT_KIND = "assembledview.screen-optimisations"
const IMPORT_MAX_ROWS = 5000
/** A day older than this is refused on import. */
const IMPORT_MAX_AGE_DAYS = 400
/** With nothing imported for this many days, the slide is skipped. */
const STALE_AFTER_DAYS = 14
const TOP_ACCOUNTS = 5

const PLATFORM_LABEL: Record<ScreenOptimisationPlatform, string> = { google_ads: "Google Ads", meta: "Meta" }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

const rowSchema = z.object({
  day: z.string().regex(ISO_DAY),
  platform: z.enum(["google_ads", "meta"]),
  accountId: z.string().regex(/^[0-9-]{1,40}$/),
  accountName: z.string().transform((v) => v.replace(/\s+/g, " ").trim()).pipe(z.string().min(1).max(120)),
  humanChanges: z.number().int().min(0).max(100_000),
})

const fileSchema = z.object({
  kind: z.literal(OPTIMISATION_IMPORT_KIND),
  version: z.literal(1),
  generatedAt: z.string(),
  rows: z.array(rowSchema).min(1).max(IMPORT_MAX_ROWS),
})

export type OptimisationDayRow = z.infer<typeof rowSchema>

/**
 * Checks an import file. Refuses a day in the future or over 400 days old,
 * and the same day, platform and account twice. An account name with a
 * dollar figure is replaced with "Ad account" (D1).
 */
export function parseOptimisationImport(
  body: unknown,
  today: string,
): { ok: true; rows: OptimisationDayRow[] } | { ok: false; error: string } {
  const parsed = fileSchema.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { ok: false, error: `Not a wall screen optimisations file: ${issue ? `${issue.path.join(".") || "file"} ${issue.message}` : "invalid"}` }
  }
  const oldest = addDaysISO(today, -IMPORT_MAX_AGE_DAYS)
  const seen = new Set<string>()
  const rows: OptimisationDayRow[] = []
  for (const r of parsed.data.rows) {
    if (r.day > today) return { ok: false, error: `${r.day} is in the future` }
    if (r.day < oldest) return { ok: false, error: `${r.day} is more than ${IMPORT_MAX_AGE_DAYS} days ago` }
    const key = `${r.day}|${r.platform}|${r.accountId}`
    if (seen.has(key)) return { ok: false, error: `${r.day} ${r.platform} ${r.accountId} appears twice` }
    seen.add(key)
    rows.push({ ...r, accountName: hasDollarFigure(r.accountName) ? "Ad account" : r.accountName })
  }
  return { ok: true, rows }
}

/**
 * The slide's numbers: the 7 days ending on the newest imported day (never
 * after today), against the 7 before. Null when nothing was imported in the
 * last 14 days.
 */
export function summariseOptimisations(
  rows: readonly Pick<OptimisationDayRow, "day" | "platform" | "accountId" | "accountName" | "humanChanges">[],
  today: string,
): ScreenOptimisations | null {
  const days = rows.map((r) => r.day).filter((d) => d <= today)
  if (days.length === 0) return null
  const through = days.reduce((a, b) => (a > b ? a : b))
  if (through < addDaysISO(today, -STALE_AFTER_DAYS)) return null
  const lastFrom = addDaysISO(through, -6)
  const priorFrom = addDaysISO(through, -13)
  const priorTo = addDaysISO(through, -7)

  let last7Days = 0
  let prior7Days = 0
  let priorRows = 0
  const byPlatform = new Map<ScreenOptimisationPlatform, number>()
  const byAccount = new Map<string, { name: string; changes: number }>()
  for (const r of rows) {
    if (r.day >= lastFrom && r.day <= through) {
      last7Days += r.humanChanges
      byPlatform.set(r.platform, (byPlatform.get(r.platform) ?? 0) + r.humanChanges)
      // One client on both platforms shows once.
      const key = r.accountName.toLowerCase()
      const cur = byAccount.get(key) ?? { name: r.accountName, changes: 0 }
      cur.changes += r.humanChanges
      byAccount.set(key, cur)
    } else if (r.day >= priorFrom && r.day <= priorTo) {
      prior7Days += r.humanChanges
      priorRows += 1
    }
  }
  const active = [...byAccount.values()].filter((a) => a.changes > 0)
  return {
    throughDate: through,
    last7Days,
    prior7Days: priorRows > 0 ? prior7Days : null,
    byPlatform: (["google_ads", "meta"] as const)
      .filter((p) => byPlatform.has(p))
      .map((p) => ({ platform: p, label: PLATFORM_LABEL[p], changes: byPlatform.get(p) ?? 0 })),
    topAccounts: active
      .sort((a, b) => b.changes - a.changes || a.name.localeCompare(b.name, "en-AU"))
      .slice(0, TOP_ACCOUNTS),
    accounts: active.length,
  }
}
