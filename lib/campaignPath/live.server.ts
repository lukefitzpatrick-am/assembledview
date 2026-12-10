/**
 * Campaign path phase F: the live loop (step 6). The only reader and writer of
 * campaign_optimisations (0153) and campaign_month_end_marks (0154). Reads
 * pacing from the stored admin portfolio snapshot and billing from
 * finance_billing_records as finance holds them. Never writes a status, a plan
 * version, a schedule, a billing record or anything in Xero or Teams.
 */
import "server-only"

import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { campaignMonthEndMarks, campaignOptimisations, financeBillingRecords, lineItems, mediaPlanMasters } from "@/db/schema"
import { getCampaignPath, type PathView } from "@/lib/campaignPath/marks.server"
import { numberedFolder } from "@/lib/campaignPath/responses"
import { graphFail, openCampaignFolder } from "@/lib/campaignPath/responses.server"
import {
  billingSummary,
  checkOptimisation,
  lineLabel,
  monthEndMonths,
  proformaFound,
  WIP_ENDED_DAYS,
  type MonthBilling,
  type MonthEndItem,
  type MonthEndMarkView,
} from "@/lib/campaignPath/live"
import { addDaysISO } from "@/lib/dates/civil"
import { isUniqueViolation } from "@/lib/db/pgError"
import { resolveBillingState } from "@/lib/finance/billingLifecycle"
import { fetchXeroBillingEvidenceByInvoiceIds } from "@/lib/finance/xeroInvoiceEvidence"
import { digestRowsFromPortfolioCampaigns, type DigestCampaignRow } from "@/lib/ops/digest/banding"
import { resolveAdminPacingDays } from "@/lib/pacing/countTo"
import { pacingScopeKey } from "@/lib/pacing/campaigns/pacingRowsCache"
import { readLatestPriorPortfolioSnapshot, readPortfolioSnapshot } from "@/lib/pacing/portfolio/portfolioSnapshotStore"

type Fail = { ok: false; status: number; error: string }
const lower = (s: string) => s.trim().toLowerCase()

/** The master's own spelling of the MBA, its dates and published version, or null. */
async function master(mbaInput: string) {
  const [m] = await getDb()
    .select({
      mba: mediaPlanMasters.mbaNumber,
      start: mediaPlanMasters.campaignStartDate,
      end: mediaPlanMasters.campaignEndDate,
      published: mediaPlanMasters.publishedVersionId,
    })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${mbaInput.trim()})`)
    .orderBy(sql`${mediaPlanMasters.mbaNumber} = ${mbaInput.trim()} DESC`)
    .limit(1)
  return m ?? null
}

// ---------- Pacing flags (Q320: the digest's flags on the campaign) ----------

export type PacingFlags = { asOfDate: string; rows: DigestCampaignRow[] }

/** The latest stored admin pacing snapshot (the digest's own source), cut to these MBAs. null when none is stored. */
export async function pacingFlagsFor(mbas: readonly string[], now = new Date()): Promise<PacingFlags | null> {
  const { asOfDate } = resolveAdminPacingDays(null, now)
  const key = { asOfDate, scopeKey: pacingScopeKey(null), liveOnly: true }
  const snap = (await readPortfolioSnapshot(key)) ?? (await readLatestPriorPortfolioSnapshot(key))
  if (!snap) return null
  const want = new Set(mbas.map(lower))
  return { asOfDate: snap.asOfDate, rows: digestRowsFromPortfolioCampaigns(snap.rows).filter((r) => want.has(lower(r.mbaNumber))) }
}

// ---------- Optimisation log (Q321) ----------

export type OptimisationView = {
  id: number
  loggedOn: string
  lineItemId: string | null
  lineLabel: string | null
  change: string
  why: string
  loggedBy: string
  loggedAt: string
}
export type PlanLine = { lineItemId: string; label: string }

/** The log (newest first) and the published plan's lines to pick from. null when no such campaign. */
export async function readOptimisations(mbaInput: string): Promise<{ entries: OptimisationView[]; lines: PlanLine[] } | null> {
  const m = await master(mbaInput)
  if (!m) return null
  const db = getDb()
  const [entries, lineRows] = await Promise.all([
    db
      .select({
        id: campaignOptimisations.id,
        loggedOn: campaignOptimisations.loggedOn,
        lineItemId: campaignOptimisations.lineItemId,
        lineLabel: campaignOptimisations.lineLabel,
        change: campaignOptimisations.change,
        why: campaignOptimisations.why,
        loggedBy: campaignOptimisations.loggedBy,
        loggedAt: campaignOptimisations.loggedAt,
      })
      .from(campaignOptimisations)
      .where(and(eq(campaignOptimisations.mbaNumber, m.mba), isNull(campaignOptimisations.archivedAt)))
      .orderBy(desc(campaignOptimisations.loggedOn), desc(campaignOptimisations.id)),
    publishedLines(m.published),
  ])
  return { entries, lines: lineRows }
}

async function publishedLines(versionId: number | null): Promise<PlanLine[]> {
  if (versionId == null) return []
  const rows = await getDb()
    .select({ lineItemId: lineItems.lineItemId, channel: lineItems.channel, publisher: lineItems.publisher, platform: lineItems.platform, buyType: lineItems.buyType, market: lineItems.market })
    .from(lineItems)
    .where(eq(lineItems.versionId, versionId))
    .orderBy(asc(lineItems.channel), asc(lineItems.position))
  return rows.map((r) => ({ lineItemId: r.lineItemId, label: lineLabel(r) || r.lineItemId }))
}

/** Adds one entry. The line, when given, must be on the published plan; its label is kept with the entry. */
export async function addOptimisation(mbaInput: string, raw: Record<string, unknown> | null, by: string, today: string): Promise<{ ok: true } | Fail> {
  const checked = checkOptimisation(raw, today)
  if (!checked.ok) return { ok: false, status: 400, error: checked.error }
  const m = await master(mbaInput)
  if (!m) return { ok: false, status: 404, error: "Campaign not found." }
  const v = checked.value
  let label: string | null = null
  if (v.lineItemId) {
    const line = (await publishedLines(m.published)).find((l) => l.lineItemId === v.lineItemId)
    if (!line) return { ok: false, status: 409, error: "That line isn't on the published plan any more. Pick it again." }
    label = line.label
  }
  await getDb()
    .insert(campaignOptimisations)
    .values({ mbaNumber: m.mba, loggedOn: v.loggedOn, lineItemId: v.lineItemId, lineLabel: label, change: v.change, why: v.why, loggedBy: by })
  return { ok: true }
}

/** Remove archives the entry (kept). Already removed answers ok. */
export async function archiveOptimisation(mbaInput: string, id: number, by: string): Promise<{ ok: true } | Fail> {
  const m = await master(mbaInput)
  if (!m) return { ok: false, status: 404, error: "Campaign not found." }
  await getDb()
    .update(campaignOptimisations)
    .set({ archivedAt: sql`now()`, archivedBy: by })
    .where(and(eq(campaignOptimisations.id, id), eq(campaignOptimisations.mbaNumber, m.mba), isNull(campaignOptimisations.archivedAt)))
  return { ok: true }
}

// ---------- Billing as finance holds it (month-end card and WIP view) ----------

/** Media billing records for these MBAs and months, by `lower(mba)|month`, with the finance hub's lifecycle state. */
async function billingFor(mbas: readonly string[], months: readonly string[]): Promise<Map<string, MonthBilling[]>> {
  const out = new Map<string, MonthBilling[]>()
  if (mbas.length === 0 || months.length === 0) return out
  const rows = await getDb()
    .select({
      mba: financeBillingRecords.mbaNumber,
      month: sql<string>`left(coalesce(${financeBillingRecords.billingMonth}, ''), 7)`,
      total: financeBillingRecords.total,
      status: financeBillingRecords.status,
      approvedAt: financeBillingRecords.approvedAt,
      exportedAt: financeBillingRecords.exportedAt,
      exportedBy: financeBillingRecords.exportedBy,
      xeroId: financeBillingRecords.matchedXeroInvoiceId,
    })
    .from(financeBillingRecords)
    .where(
      and(
        eq(financeBillingRecords.billingType, "media"),
        // Some stored months are YYYY-MM-01, as the other finance readers allow.
        inArray(sql<string>`left(coalesce(${financeBillingRecords.billingMonth}, ''), 7)`, [...months]),
        inArray(sql<string>`lower(btrim(${financeBillingRecords.mbaNumber}))`, mbas.map(lower)),
      ),
    )
  const xero = await fetchXeroBillingEvidenceByInvoiceIds(rows.flatMap((r) => (r.xeroId ? [r.xeroId] : [])))
  for (const r of rows) {
    if (String(r.status ?? "").toLowerCase() === "cancelled") continue
    const { state } = resolveBillingState({
      approvedAt: r.approvedAt,
      exportedAt: r.exportedAt,
      exportedBy: r.exportedBy,
      xero: r.xeroId ? (xero.get(r.xeroId.trim()) ?? null) : null,
      unapprovedXeroIsOutsideAv: true,
    })
    const key = `${lower(r.mba ?? "")}|${r.month}`
    out.set(key, [...(out.get(key) ?? []), { total: Number(r.total), state }])
  }
  return out
}

// ---------- Month-end card (Q323) ----------

export type MonthEndCard = {
  month: string
  marks: MonthEndMarkView[]
  /** A file in 13 changed in the month or by the 15th of the next (the AA proforma), when 13 could be read. */
  aaFound: { name: string; webUrl: string } | null
  billing: ReturnType<typeof billingSummary>
}
export type MonthEndView = { cards: MonthEndCard[]; folder13Url: string | null; folderNote: string | null }

export async function readMonthEnd(mbaInput: string, today: string): Promise<MonthEndView | null> {
  const m = await master(mbaInput)
  if (!m) return null
  const months = monthEndMonths(m.start, m.end, today)
  if (months.length === 0) return { cards: [], folder13Url: null, folderNote: null }
  const [marks, billing, folder] = await Promise.all([
    getDb()
      .select({ month: campaignMonthEndMarks.month, item: campaignMonthEndMarks.item, markedBy: campaignMonthEndMarks.markedBy, markedAt: campaignMonthEndMarks.markedAt })
      .from(campaignMonthEndMarks)
      .where(and(eq(campaignMonthEndMarks.mbaNumber, m.mba), inArray(campaignMonthEndMarks.month, months), isNull(campaignMonthEndMarks.archivedAt))),
    billingFor([m.mba], months),
    folder13(m.mba),
  ])
  return {
    folder13Url: folder.url,
    folderNote: folder.note,
    cards: months.map((month) => {
      const found = proformaFound(folder.files, month)
      return {
        month,
        marks: marks.filter((k) => k.month === month).map(({ item, markedBy, markedAt }) => ({ item: item as MonthEndItem, markedBy, markedAt: new Date(markedAt).toISOString() })),
        aaFound: found ? { name: found.name, webUrl: found.webUrl } : null,
        billing: billingSummary(billing.get(`${lower(m.mba)}|${month}`) ?? []),
      }
    }),
  }
}

/** The files in the campaign's 13. Advertising Associates. A failed read is a note, never a broken card. */
async function folder13(mba: string): Promise<{ url: string | null; files: { name: string; webUrl: string; modified: string | null; isFolder: boolean }[]; note: string | null }> {
  try {
    const folder = await openCampaignFolder(mba)
    if (!folder.ok) return { url: null, files: [], note: folder.error }
    const f13 = numberedFolder(folder.children, 13)
    if (!f13) return { url: null, files: [], note: "No 13. Advertising Associates folder in this campaign's Teams folder." }
    return { url: f13.webUrl, files: await folder.writer.listChildren(folder.siteId, f13.id), note: null }
  } catch (err) {
    console.warn("[campaign-live] folder 13 read failed", err)
    return { url: null, files: [], note: graphFail(err, "Could not read 13. Advertising Associates.").error }
  }
}

/** Ticks or unticks one month-end item. Untick archives the active row. Already as asked answers ok. */
export async function setMonthEndMark(mbaInput: string, month: string, item: MonthEndItem, on: boolean, by: string, today: string): Promise<{ ok: true } | Fail> {
  const m = await master(mbaInput)
  if (!m) return { ok: false, status: 404, error: "Campaign not found." }
  if (!monthEndMonths(m.start, m.end, today).includes(month)) return { ok: false, status: 409, error: "That month isn't on this campaign's month-end card." }
  const db = getDb()
  if (on) {
    try {
      await db.insert(campaignMonthEndMarks).values({ mbaNumber: m.mba, month, item, markedBy: by })
    } catch (err) {
      if (!isUniqueViolation(err)) throw err // already ticked (a second tab): nothing to save
    }
  } else {
    await db
      .update(campaignMonthEndMarks)
      .set({ archivedAt: sql`now()`, archivedBy: by })
      .where(and(eq(campaignMonthEndMarks.mbaNumber, m.mba), eq(campaignMonthEndMarks.month, month), eq(campaignMonthEndMarks.item, item), isNull(campaignMonthEndMarks.archivedAt)))
  }
  return { ok: true }
}

// ---------- Client WIP view (Q322) ----------

/** Each campaign's strip, five campaigns at a time (each read is about five small queries). */
async function pathsInTurn(mbas: readonly string[], today: string): Promise<(PathView | null)[]> {
  const out: (PathView | null)[] = []
  for (let i = 0; i < mbas.length; i += 5) out.push(...(await Promise.all(mbas.slice(i, i + 5).map((mba) => getCampaignPath(mba, today)))))
  return out
}

export type WipRow = {
  mba: string
  campaignName: string | null
  status: string | null
  start: string | null
  end: string | null
  path: PathView
  approvalWaiting: boolean
  pacing: DigestCampaignRow[]
  billing: ReturnType<typeof billingSummary>
}
export type WipView = { month: string; pacingAsOf: string | null; rows: WipRow[] }

/**
 * Each current campaign of these clients (a client group's member ids): not
 * cancelled or closed, and ended no more than WIP_ENDED_DAYS ago. Soonest end first.
 */
export async function clientWip(clientIds: readonly number[], today: string): Promise<WipView> {
  const month = today.slice(0, 7)
  if (clientIds.length === 0) return { month, pacingAsOf: null, rows: [] }
  const since = addDaysISO(today, -WIP_ENDED_DAYS)
  const masters = await getDb()
    .select({ mba: mediaPlanMasters.mbaNumber, name: mediaPlanMasters.campaignName, status: mediaPlanMasters.campaignStatus, start: mediaPlanMasters.campaignStartDate, end: mediaPlanMasters.campaignEndDate })
    .from(mediaPlanMasters)
    .where(
      and(
        inArray(mediaPlanMasters.clientId, [...clientIds]),
        sql`coalesce(lower(${mediaPlanMasters.campaignStatus}), '') <> 'cancelled'`,
        sql`(${mediaPlanMasters.campaignEndDate} IS NULL OR ${mediaPlanMasters.campaignEndDate} >= ${since})`,
      ),
    )
    .orderBy(sql`${mediaPlanMasters.campaignEndDate} ASC NULLS LAST`, asc(mediaPlanMasters.mbaNumber))
  const mbas = masters.map((m) => m.mba)
  const [paths, pacing, billing] = await Promise.all([
    pathsInTurn(mbas, today),
    pacingFlagsFor(mbas).catch((err: unknown) => {
      console.warn("[campaign-live] pacing snapshot read failed", err)
      return null
    }),
    billingFor(mbas, [month]),
  ])
  const rows: WipRow[] = []
  masters.forEach((m, i) => {
    const path = paths[i]
    if (!path || path.closed || path.cancelled) return
    rows.push({
      mba: m.mba,
      campaignName: m.name,
      status: m.status,
      start: m.start,
      end: m.end,
      path,
      // Review is the step now: a version is out with the client and not yet approved.
      approvalWaiting: path.steps.find((s) => s.key === "review")?.state === "now",
      pacing: pacing?.rows.filter((r) => lower(r.mbaNumber) === lower(m.mba)) ?? [],
      billing: billingSummary(billing.get(`${lower(m.mba)}|${month}`) ?? []),
    })
  })
  return { month, pacingAsOf: pacing?.asOfDate ?? null, rows }
}
