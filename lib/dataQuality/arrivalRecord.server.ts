/**
 * The daily arrival record (Q458) and what hangs off it: the 10:00 email to
 * the team when a source is missing or late (Q466), and the list the home page
 * shows when data is missing (Q452: missing only).
 *
 * `/api/cron/data-source-arrivals` calls `recordArrivals` every 30 minutes
 * from 05:00 to 14:59 Melbourne. Each run reads Snowflake once, judges every
 * source (`judgeSource`) and upserts today's row. `first_synced_at` is the
 * sync time the first run that saw a sync today recorded, and never moves,
 * so a second sync later in the day does not make a source late.
 *
 * Before migration 0165 runs the table is missing: the reads return nothing
 * and the cron reports `no table`, so the code is safe to ship first.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb, type Db } from "@/db"
import { melbourneParts, type MelbourneParts } from "@/lib/dates/melbourne"
import { getOpsEmailRecipients, sendHtmlEmail } from "@/lib/email/sendHtmlEmail"
import { sqlStateOf } from "@/lib/db/pgError"
import { rowsOf } from "@/lib/xero/dbRows"

import { ARRIVAL_LABEL, SOURCES, judgeSource, type ArrivalState, type SourceArrivalRead, type SourceKey } from "./sourceArrival"
import { readSourceArrival } from "./sourceArrival.server"

type Exec = Pick<Db, "execute">

export type ArrivalRow = {
  sourceKey: SourceKey
  state: ArrivalState
  syncedAt: string | null
  firstSyncedAt: string | null
  rowsYesterday: number
  liveLines: number
}

/** Before 0165 runs: undefined_table. Anything else is a real failure. */
function noTable(err: unknown): boolean {
  return sqlStateOf(err) === "42P01"
}

/** First sync seen today per source, from the record. Empty before 0165 or before the first run. */
export async function readFirstSyncs(day: string, db: Exec = getDb()): Promise<Map<SourceKey, string>> {
  try {
    const rows = rowsOf<{ source_key: SourceKey; first_synced_at: string | null }>(
      await db.execute(sql`SELECT source_key, first_synced_at FROM data_source_arrivals WHERE day = ${day}::date`),
    )
    return new Map(rows.filter((r) => r.first_synced_at).map((r) => [r.source_key, r.first_synced_at!]))
  } catch (err) {
    if (noTable(err)) return new Map()
    throw err
  }
}

/** Fills each read's `firstSyncedAt`: the record's, else today's sync if it is today. Pure; exported for tests. */
export function withFirstSyncs(reads: SourceArrivalRead[], stored: Map<SourceKey, string>, today: string): SourceArrivalRead[] {
  return reads.map((r) => ({
    ...r,
    firstSyncedAt: stored.get(r.key) ?? (r.syncedAt?.slice(0, 10) === today ? r.syncedAt : null),
  }))
}

/** One row per source for today. Pure; exported for tests. */
export function arrivalRows(reads: SourceArrivalRead[], now: MelbourneParts): ArrivalRow[] {
  return SOURCES.map((def) => {
    const read = reads.find((r) => r.key === def.key) ?? { key: def.key, days: [], syncedAt: null, liveLines: 0, lastFile: null }
    const judged = judgeSource(def, read, now)
    return {
      sourceKey: def.key,
      state: judged.state,
      syncedAt: read.syncedAt,
      firstSyncedAt: read.firstSyncedAt ?? null,
      rowsYesterday: judged.rowsYesterday,
      liveLines: read.liveLines,
    }
  })
}

async function upsertRows(day: string, rows: ArrivalRow[], db: Exec): Promise<void> {
  for (const r of rows) {
    await db.execute(sql`
      INSERT INTO data_source_arrivals (day, source_key, state, synced_at, first_synced_at, rows_yesterday, live_lines)
      VALUES (${day}::date, ${r.sourceKey}, ${r.state}, ${r.syncedAt}, ${r.firstSyncedAt}, ${r.rowsYesterday}, ${r.liveLines})
      ON CONFLICT (day, source_key) DO UPDATE SET
        state = EXCLUDED.state, synced_at = EXCLUDED.synced_at,
        first_synced_at = COALESCE(data_source_arrivals.first_synced_at, EXCLUDED.first_synced_at),
        rows_yesterday = EXCLUDED.rows_yesterday, live_lines = EXCLUDED.live_lines, checked_at = now()
    `)
  }
}

/** Sources the 10:00 email names (Q466): missing or late. */
export function lateOrMissing(rows: readonly ArrivalRow[]): ArrivalRow[] {
  return rows.filter((r) => r.state === "missing" || r.state === "late")
}

const label = (key: SourceKey) => SOURCES.find((s) => s.key === key)?.label ?? key

export function buildLateEmail(rows: readonly ArrivalRow[], baseUrl: string): { subject: string; text: string; html: string } {
  const names = rows.map((r) => label(r.sourceKey))
  const subject = `Data check: ${names.join(", ")} ${rows.length === 1 ? "is" : "are"} missing or late`
  const lines = rows.map(
    (r) =>
      `${label(r.sourceKey)}: ${ARRIVAL_LABEL[r.state]}. ${r.syncedAt ? `Last synced ${r.syncedAt}.` : "No sync seen."} ${r.liveLines} live plan line${r.liveLines === 1 ? "" : "s"}.`,
  )
  const link = baseUrl ? `${baseUrl.replace(/\/$/, "")}/data-quality/sources` : ""
  const text = [...lines, "", link ? `Open Data quality: ${link}` : "Open Data quality > Sources in AssembledView."].join("\n")
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  const html = `<p>${lines.map(esc).join("<br>")}</p><p>${link ? `<a href="${esc(link)}">Open Data quality, Sources</a>` : "Open Data quality, Sources in AssembledView."}</p>`
  return { subject, text, html }
}

export type RecordIo = {
  read?: () => Promise<SourceArrivalRead[]>
  db?: Exec
  send?: (email: { to: string[]; subject: string; html: string; text: string }) => Promise<void>
  recipients?: string[]
  baseUrl?: string
}

type EmailStatus = "sent" | "nothing late" | "already decided" | "not yet" | "no recipients"

export type RecordResult =
  | { skipped: "outside hours" | "no table" }
  | { recorded: number; emailed: { fivetran: EmailStatus; files: EmailStatus } }

/**
 * Q466: the email at 10:00. Email files are due at 10:00 and only late or
 * missing from 11:00 (Q457), so they get their own decision at 11:00: at most
 * one email a day for each, and none when all is fine.
 */
const EMAIL_PASSES = [
  { name: "fivetran", kind: "data_source_late", hour: 10, files: false },
  { name: "files", kind: "data_source_late_files", hour: 11, files: true },
] as const

// drizzle spreads a JS array into a value list, so the recipients go in as one JSON value.
async function claimDay(kind: string, day: string, recipients: string[], db: Exec): Promise<boolean> {
  const rows = rowsOf(
    await db.execute(sql`
      INSERT INTO report_digest_sends (kind, period_start, recipients, run_count)
      VALUES (${kind}, ${day}::date, ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(recipients)}::jsonb)), ${recipients.length})
      ON CONFLICT DO NOTHING RETURNING kind
    `),
  )
  return rows.length > 0
}

export async function recordArrivals(nowDate: Date = new Date(), io: RecordIo = {}): Promise<RecordResult> {
  const now = melbourneParts(nowDate)
  if (now.hour < 5 || now.hour > 14) return { skipped: "outside hours" }
  const db = io.db ?? getDb()
  let stored: Map<SourceKey, string>
  try {
    stored = await readFirstSyncs(now.ymd, db)
    // Probe the table before the Snowflake read, so a missing table costs nothing.
    await db.execute(sql`SELECT 1 FROM data_source_arrivals LIMIT 1`)
  } catch (err) {
    if (noTable(err)) return { skipped: "no table" }
    throw err
  }
  const reads = withFirstSyncs(await (io.read ?? readSourceArrival)(), stored, now.ymd)
  const rows = arrivalRows(reads, now)
  await upsertRows(now.ymd, rows, db)

  const to = (io.recipients ?? getOpsEmailRecipients()).map((e) => e.trim()).filter(Boolean)
  const isFile = (r: ArrivalRow) => SOURCES.find((s) => s.key === r.sourceKey)?.weekdaysOnly ?? false
  const emailed = { fivetran: "not yet", files: "not yet" } as Record<"fivetran" | "files", EmailStatus>
  for (const pass of EMAIL_PASSES) {
    if (now.hour < pass.hour) continue
    const problems = lateOrMissing(rows).filter((r) => isFile(r) === pass.files)
    // The first run from the pass hour decides for the day, even when all is fine: never a late email at 14:00.
    if (!(await claimDay(pass.kind, now.ymd, problems.length ? to : [], db))) emailed[pass.name] = "already decided"
    else if (!problems.length) emailed[pass.name] = "nothing late"
    else if (!to.length) emailed[pass.name] = "no recipients"
    else {
      try {
        await (io.send ?? ((e) => sendHtmlEmail(e)))({ to, ...buildLateEmail(problems, io.baseUrl ?? process.env.APP_BASE_URL ?? "") })
      } catch (err) {
        // Free the day so the next run tries again.
        await db.execute(sql`DELETE FROM report_digest_sends WHERE kind = ${pass.kind} AND period_start = ${now.ymd}::date`)
        throw err
      }
      emailed[pass.name] = "sent"
    }
  }
  return { recorded: rows.length, emailed }
}

/** Today's missing sources, for the home page notice (Q452: missing data only). Empty before 0165. */
export async function listMissingToday(nowDate: Date = new Date(), db: Exec = getDb()): Promise<{ sourceKey: SourceKey; label: string; syncedAt: string | null }[]> {
  try {
    const rows = rowsOf<{ source_key: SourceKey; synced_at: string | null }>(
      await db.execute(sql`
        SELECT source_key, synced_at FROM data_source_arrivals
        WHERE day = ${melbourneParts(nowDate).ymd}::date AND state = 'missing'
        ORDER BY source_key
      `),
    )
    return rows.map((r) => ({ sourceKey: r.source_key, label: label(r.source_key), syncedAt: r.synced_at }))
  } catch (err) {
    if (noTable(err)) return []
    throw err
  }
}
