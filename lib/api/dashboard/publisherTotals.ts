/**
 * Publishers list money columns (Q637): media booked this financial year,
 * clients, live campaigns and the latest campaign start, per publisher.
 *
 * Same rules as the publisher page (`getPublisherDashboardData`): published
 * booked / approved / completed versions, delivery (else billing) schedule
 * months inside the FY, the publisher's ticked media types, and
 * `lineItemMatchesPublisher`. One pass over the lines instead of one pass per
 * publisher. Ex GST, as the plans store it.
 */
import type { Publisher } from "@/lib/types/publisher"
import { buildAllowedScheduleLabels } from "@/lib/publisher/scheduleLabels"
import { resolveCatalogueIdForProfileName } from "@/lib/mediaplans/ingest/publisherCatalogueJoin"
import { lineItemMatchesPublisher } from "./lineItemMatchesPublisher"
import { getAustralianFinancialYear, getMonthYearValue, normalizeSchedule, parseMoney, parseMonthYear } from "./shared"

export type PublisherListTotals = {
  bookedFy: number
  clients: number
  /** Campaigns running today. */
  live: number
  /** The latest campaign start (YYYY-MM-DD), past or future. */
  latestStart: string | null
}

type Target = { publisher: Pick<Publisher, "id" | "publisher_name" | "publisherid">; allowed: Set<string> }

function lower(value: unknown): string {
  return String(value ?? "").trim().toLowerCase()
}

/** Publishers a line could belong to, checked with the exact page matcher. */
function targetsForLine(li: any, byId: Map<number, Target>, byKey: Map<string, Target[]>): Target[] {
  const ids = new Set<number>()
  const fk = Number(li?.publisher_id ?? li?.publisherId)
  const rawFk = li?.publisher_id ?? li?.publisherId
  if (rawFk != null && rawFk !== "" && Number.isFinite(fk)) ids.add(fk)
  const stamps = [li?.header1, li?.publisher, li?.publisherid].map((v) => String(v ?? "").trim()).filter(Boolean)
  for (const stamp of stamps) {
    const joined = resolveCatalogueIdForProfileName(stamp)
    if (joined != null) ids.add(joined)
  }
  const out = new Map<number, Target>()
  for (const id of ids) {
    const t = byId.get(id)
    if (t) out.set(id, t)
  }
  for (const stamp of stamps) for (const t of byKey.get(stamp.toLowerCase()) ?? []) out.set(t.publisher.id, t)
  return [...out.values()].filter((t) => lineItemMatchesPublisher(li, t.publisher))
}

export function publisherTotalsFromVersions(
  publishers: readonly Publisher[],
  chosenByMba: Record<string, any>,
  now: Date,
  today: string,
): Map<number, PublisherListTotals> {
  const { start: fyStart, end: fyEnd } = getAustralianFinancialYear(now)
  const byId = new Map<number, Target>()
  const byKey = new Map<string, Target[]>()
  for (const p of publishers) {
    const t: Target = { publisher: p, allowed: buildAllowedScheduleLabels(p as unknown as Record<string, unknown>) }
    byId.set(p.id, t)
    for (const key of [lower(p.publisher_name), lower(p.publisherid)]) {
      if (!key) continue
      byKey.set(key, [...(byKey.get(key) ?? []), t])
    }
  }

  const spend = new Map<number, number>()
  const clients = new Map<number, Set<string>>()
  const live = new Map<number, number>()
  const latest = new Map<number, string>()

  for (const version of Object.values(chosenByMba)) {
    const schedule = normalizeSchedule(
      version?.deliverySchedule || version?.delivery_schedule || version?.billingSchedule || version?.billing_schedule,
    )
    const campaignSpend = new Map<number, number>()
    for (const entry of schedule) {
      const monthDate = parseMonthYear(getMonthYearValue(entry))
      if (!monthDate || monthDate < fyStart || monthDate > fyEnd) continue
      for (const mt of Array.isArray(entry?.mediaTypes) ? entry.mediaTypes : []) {
        const label = mt?.mediaType || mt?.media_type || mt?.type || mt?.name || mt?.channel || "Unspecified"
        for (const li of Array.isArray(mt?.lineItems) ? mt.lineItems : []) {
          const amount = parseMoney(li?.amount)
          if (amount <= 0) continue
          for (const t of targetsForLine(li, byId, byKey)) {
            if (t.allowed.size > 0 && !t.allowed.has(label)) continue
            campaignSpend.set(t.publisher.id, (campaignSpend.get(t.publisher.id) ?? 0) + amount)
          }
        }
      }
    }
    if (campaignSpend.size === 0) continue
    const client = lower(version?.mp_client_name || version?.client_name || version?.mp_clientname)
    const start = String(version?.campaign_start_date || version?.mp_campaigndates_start || "").slice(0, 10)
    const end = String(version?.campaign_end_date || version?.mp_campaigndates_end || "").slice(0, 10)
    for (const [id, amount] of campaignSpend) {
      spend.set(id, (spend.get(id) ?? 0) + amount)
      if (client) clients.set(id, (clients.get(id) ?? new Set()).add(client))
      if (start && end && start <= today && end >= today) live.set(id, (live.get(id) ?? 0) + 1)
      if (start && start > (latest.get(id) ?? "")) latest.set(id, start)
    }
  }

  const out = new Map<number, PublisherListTotals>()
  for (const [id, bookedFy] of spend) {
    out.set(id, { bookedFy, clients: clients.get(id)?.size ?? 0, live: live.get(id) ?? 0, latestStart: latest.get(id) ?? null })
  }
  return out
}
