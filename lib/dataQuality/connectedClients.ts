/**
 * Data quality > Connected clients (Luke 16 Dec 2026): who is coming through
 * each delivery source in the last 30 days, and clients with a live plan line
 * on a source but nothing from it. Another check for "why isn't my data there".
 *
 * Pure: no Snowflake, no Postgres. Client-safe. The read is
 * ./connectedClients.server.ts.
 */
import { addDaysISO } from "@/lib/dates/civil"
import { roundMoney2 } from "@/lib/money/cents"

import { SOURCES, type SourceDef, type SourceKey } from "./sourceArrival"

/**
 * Which source a plan line should come through, from its channel and its
 * free-text platform and publisher (lower case match). Lines on any other
 * source (CM360 ad serving included) map to none and are left out.
 */
export function sourceForPlanLine(channel: string | null | undefined, platform: string | null | undefined, publisher: string | null | undefined): SourceKey | null {
  const ch = String(channel ?? "").trim().toLowerCase()
  const p = String(platform ?? "").toLowerCase()
  const pub = String(publisher ?? "").toLowerCase()
  if (ch === "search") {
    if (p.includes("google")) return "google_ads"
    if (p.includes("bing") || p.includes("microsoft")) return "microsoft_ads"
    return null
  }
  if (ch === "social") {
    if (p.includes("meta") || p.includes("facebook") || p.includes("instagram")) return "meta"
    if (p.includes("tiktok")) return "tiktok"
    if (p.includes("pinterest")) return "pinterest"
    if (p.includes("reddit")) return "reddit"
    return null
  }
  if (ch.startsWith("prog_")) {
    if (p.includes("dv360")) return "dv360"
    if (p.includes("taboola")) return "taboola"
    if (p.includes("vistar")) return "vistar"
    if (p.includes("channel factory")) return "channel_factory"
    return null
  }
  if ((ch === "digi_video" || ch === "digi_display") && (p.includes("channel factory") || pub.includes("channel factory"))) return "channel_factory"
  return null
}

/** One CONNECTED_SQL row after Meta's ad set ids became ad accounts. */
export type ConnectedRead = {
  src: string
  /** Search customer id or Meta ad account id; null for sources whose facts carry no account. */
  account: string | null
  /** Lower case MBA of the published line the row matched; null when it matched none. */
  mba: string | null
  /** YYYY-MM-DD */
  lastDay: string
  rows: number
  spend: number
}

/** A published plan line live yesterday, on a source. */
export type LivePlanLine = { source: SourceKey; mba: string; clientName: string | null; lineItemId: string }

type ConnectedAccount = { id: string; name: string | null }

export type ConnectedRow = {
  /** Null with plans: the plan's client has no name. Null with no plans: not matched to a plan. */
  clientName: string | null
  /** Lower case MBAs; empty when the delivery matched no published line. */
  mbas: string[]
  accounts: ConnectedAccount[]
  lastDay: string
  rows: number
  spend: number
  /** In by yesterday (Melbourne), or by the last weekday for weekday-only sources. */
  fresh: boolean
}

export type NotComing = { clientName: string | null; mbas: string[]; lines: number }

export type ConnectedSource = {
  key: SourceKey
  label: string
  via: SourceDef["via"]
  rows: ConnectedRow[]
  notComing: NotComing[]
}

export type AccountNameMaps = { google_ads: Record<string, string>; meta: Record<string, string> }

/** The day a source's newest rows must reach to be up to date: yesterday, or the last weekday on or before it. */
export function freshFrom(def: Pick<SourceDef, "weekdaysOnly">, todayYmd: string): string {
  let day = addDaysISO(todayYmd, -1)
  if (!def.weekdaysOnly) return day
  for (;;) {
    const wd = new Date(`${day}T00:00:00Z`).getUTCDay()
    if (wd !== 0 && wd !== 6) return day
    day = addDaysISO(day, -1)
  }
}

const sortText = (a: string, b: string) => a.localeCompare(b, "en-AU", { sensitivity: "base" })

/**
 * Per source in SOURCES order: delivery grouped by client (all of a client's
 * plans on one row; delivery on no published line is one row per account,
 * or one row for the source when it carries no account), then the clients
 * with a live line on the source and no delivery from it matched to any of
 * their plans.
 */
export function shapeConnected(input: {
  reads: readonly ConnectedRead[]
  liveLines: readonly LivePlanLine[]
  /** Lower case MBA → client name. */
  clientNames: Readonly<Record<string, string>>
  accountNames: AccountNameMaps
  /** Melbourne today, YYYY-MM-DD. */
  todayYmd: string
}): ConnectedSource[] {
  const { reads, liveLines, clientNames, accountNames, todayYmd } = input
  return SOURCES.map((def) => {
    const from = freshFrom(def, todayYmd)
    const names = def.key === "google_ads" ? accountNames.google_ads : def.key === "meta" ? accountNames.meta : {}
    type Acc = ConnectedRow & { accountIds: Set<string> }
    const groups = new Map<string, Acc>()
    for (const r of reads) {
      if (r.src !== def.key) continue
      const mba = r.mba?.trim().toLowerCase() || null
      const client = mba ? clientNames[mba]?.trim() || null : null
      const key = mba ? (client ? `c:${client.toLowerCase()}` : `m:${mba}`) : `u:${r.account ?? ""}`
      let g = groups.get(key)
      if (!g) {
        g = { clientName: client, mbas: [], accounts: [], accountIds: new Set(), lastDay: "", rows: 0, spend: 0, fresh: false }
        groups.set(key, g)
      }
      if (mba && !g.mbas.includes(mba)) g.mbas.push(mba)
      if (r.account && !g.accountIds.has(r.account)) {
        g.accountIds.add(r.account)
        g.accounts.push({ id: r.account, name: names[r.account] ?? null })
      }
      if (r.lastDay > g.lastDay) g.lastDay = r.lastDay
      g.rows += r.rows
      g.spend += r.spend
    }
    const rows: ConnectedRow[] = [...groups.values()]
      .map(({ accountIds: _ids, ...g }) => ({
        ...g,
        mbas: [...g.mbas].sort(),
        accounts: [...g.accounts].sort((a, b) => sortText(a.name ?? a.id, b.name ?? b.id)),
        spend: roundMoney2(g.spend),
        fresh: g.lastDay >= from,
      }))
      // Clients A to Z, then delivery on no plan.
      .sort((a, b) =>
        Number(a.mbas.length === 0) - Number(b.mbas.length === 0) ||
        sortText(a.clientName ?? a.mbas[0] ?? a.accounts[0]?.id ?? "", b.clientName ?? b.mbas[0] ?? b.accounts[0]?.id ?? ""),
      )

    const deliveredMbas = new Set(rows.flatMap((r) => r.mbas))
    const deliveredClients = new Set(rows.flatMap((r) => (r.clientName && r.mbas.length ? [r.clientName.toLowerCase()] : [])))
    const gaps = new Map<string, NotComing & { lineIds: Set<string> }>()
    for (const l of liveLines) {
      if (l.source !== def.key) continue
      const mba = l.mba.trim().toLowerCase()
      const client = l.clientName?.trim() || null
      const key = client ? `c:${client.toLowerCase()}` : `m:${mba}`
      let g = gaps.get(key)
      if (!g) {
        g = { clientName: client, mbas: [], lines: 0, lineIds: new Set() }
        gaps.set(key, g)
      }
      if (!g.mbas.includes(mba)) g.mbas.push(mba)
      g.lineIds.add(l.lineItemId.trim().toLowerCase())
    }
    const notComing: NotComing[] = [...gaps.values()]
      .filter((g) => !(g.clientName && deliveredClients.has(g.clientName.toLowerCase())) && !g.mbas.some((m) => deliveredMbas.has(m)))
      .map(({ lineIds, ...g }) => ({ ...g, mbas: [...g.mbas].sort(), lines: lineIds.size }))
      .sort((a, b) => sortText(a.clientName ?? a.mbas[0] ?? "", b.clientName ?? b.mbas[0] ?? ""))

    return { key: def.key, label: def.label, via: def.via, rows, notComing }
  })
}

const text = (v: unknown): string | null => {
  const s = String(v ?? "").trim()
  return s ? s : null
}

/**
 * CONNECTED_SQL rows to reads. Meta rows carry the ad set id (PID); its ad
 * account comes from `metaAccounts` (ad set id → account id). Without it (the
 * lookup failed) Meta rows have no account.
 */
export function connectedReadsFromRows(rows: readonly Record<string, unknown>[], metaAccounts: ReadonlyMap<string, string> | null): ConnectedRead[] {
  return rows.flatMap((r) => {
    const src = text(r.SRC)
    const lastDay = r.LAST_DAY instanceof Date ? r.LAST_DAY.toISOString().slice(0, 10) : text(r.LAST_DAY)?.slice(0, 10)
    if (!src || !lastDay) return []
    const pid = text(r.PID)
    const account = src === "meta" ? (pid && metaAccounts?.get(pid)) || null : text(r.ACCT)
    return [{ src, account, mba: text(r.MBA)?.toLowerCase() ?? null, lastDay, rows: Number(r.N) || 0, spend: Number(r.SP) || 0 }]
  })
}

/** Ad set ids on the Meta rows, for the account lookup. */
export function metaAdSetIds(rows: readonly Record<string, unknown>[]): string[] {
  return [...new Set(rows.flatMap((r) => (r.SRC === "meta" && text(r.PID) ? [text(r.PID)!] : [])))]
}
