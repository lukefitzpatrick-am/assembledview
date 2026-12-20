/**
 * Data quality > Connected clients (Luke 16 Dec 2026): who is coming through
 * each delivery source in the last 30 days, and clients with a live plan line
 * on a source but nothing from it. Another check for "why isn't my data there".
 *
 * Pure: no Snowflake, no Postgres. Client-safe. The read is
 * ./connectedClients.server.ts.
 */
import type { PlatformAccountPlatform } from "@/lib/clients/platformAccounts"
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

/** One CONNECTED_SQL row after its ad set, ad group or placement became an account. */
export type ConnectedRead = {
  src: string
  /** The ad account id (search customer id; Meta, TikTok, Pinterest or Reddit account); null when none. */
  accountId: string | null
  /** An account known only by name: the DV360 or CM360 advertiser. Null otherwise. */
  accountName: string | null
  /** Lower case MBA of the published line the row matched; null when it matched none. */
  mba: string | null
  /** YYYY-MM-DD */
  lastDay: string
  rows: number
  spend: number
}

/**
 * The Platform accounts platform (client_platform_accounts) each source's
 * account is saved under when a client is assigned to it (Luke 20 Dec). Ids
 * for most, the advertiser name for DV360 and CM360. Sources with no account
 * (Taboola, partner files) can't be assigned.
 */
export const ASSIGN_PLATFORM: Partial<Record<SourceKey, PlatformAccountPlatform>> = {
  google_ads: "google_ads",
  microsoft_ads: "microsoft_ads",
  meta: "meta_ads",
  tiktok: "tiktok",
  pinterest: "pinterest",
  reddit: "reddit",
  dv360: "dv360",
  cm360: "cm360",
}

/** An active Platform accounts row: the client assigned to an ad account. */
export type AssignedAccount = { id: number; clientId: number; clientName: string }
/** Platform → lower case account ref → its assignment. */
export type AssignedAccounts = Partial<Record<string, Readonly<Record<string, AssignedAccount>>>>

/** The ref an account is saved and looked up by: its id, else (DV360, CM360) its name. */
export const accountRef = (a: { id: string | null; name: string | null }): string | null => a.id ?? a.name

/** A published plan line live yesterday, on a source. */
export type LivePlanLine = { source: SourceKey; mba: string; clientName: string | null; lineItemId: string }

/** Name, id or both; DV360 and CM360 advertisers have a name and no id. */
type ConnectedAccount = { id: string | null; name: string | null }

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
  /** Delivery on no plan only: the client assigned to its account (clientName is that client). */
  assigned?: AssignedAccount
}

/** `arriving`: accounts assigned to this client whose delivery matches no plan line yet. */
export type NotComing = { clientName: string | null; mbas: string[]; lines: number; arriving: string[] }

export type ConnectedSource = {
  key: SourceKey
  label: string
  via: SourceDef["via"]
  rows: ConnectedRow[]
  notComing: NotComing[]
}

/** Source → account id → account name (readAccountNames); a source left out shows ids. */
export type AccountNameMaps = Partial<Record<SourceKey, Readonly<Record<string, string>>>>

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
const accountLabel = (a: ConnectedAccount | undefined) => a?.name ?? a?.id ?? ""

/**
 * Per source in SOURCES order: delivery grouped by client (all of a client's
 * plans on one row; delivery on no published line is one row per account,
 * or one row for the source when it carries no account), each account its
 * name beside its id, then the clients
 * with a live line on the source and no delivery from it matched to any of
 * their plans.
 */
export function shapeConnected(input: {
  reads: readonly ConnectedRead[]
  liveLines: readonly LivePlanLine[]
  /** Lower case MBA → client name. */
  clientNames: Readonly<Record<string, string>>
  accountNames: AccountNameMaps
  /** Clients assigned to accounts (Platform accounts); an assigned account's unmatched rows carry its client. */
  assigned?: AssignedAccounts
  /** Melbourne today, YYYY-MM-DD. */
  todayYmd: string
}): ConnectedSource[] {
  const { reads, liveLines, clientNames, accountNames, assigned = {}, todayYmd } = input
  return SOURCES.map((def) => {
    const from = freshFrom(def, todayYmd)
    const names = accountNames[def.key] ?? {}
    type Acc = ConnectedRow & { accountKeys: Set<string> }
    const groups = new Map<string, Acc>()
    for (const r of reads) {
      if (r.src !== def.key) continue
      const mba = r.mba?.trim().toLowerCase() || null
      const client = mba ? clientNames[mba]?.trim() || null : null
      const accountKey = r.accountId ? `i:${r.accountId}` : r.accountName ? `n:${r.accountName.toLowerCase()}` : null
      const key = mba ? (client ? `c:${client.toLowerCase()}` : `m:${mba}`) : `u:${accountKey ?? ""}`
      let g = groups.get(key)
      if (!g) {
        g = { clientName: client, mbas: [], accounts: [], accountKeys: new Set(), lastDay: "", rows: 0, spend: 0, fresh: false }
        groups.set(key, g)
      }
      if (mba && !g.mbas.includes(mba)) g.mbas.push(mba)
      if (accountKey && !g.accountKeys.has(accountKey)) {
        g.accountKeys.add(accountKey)
        g.accounts.push(r.accountId ? { id: r.accountId, name: names[r.accountId] ?? null } : { id: null, name: r.accountName })
      }
      if (r.lastDay > g.lastDay) g.lastDay = r.lastDay
      g.rows += r.rows
      g.spend += r.spend
    }
    const platform = ASSIGN_PLATFORM[def.key]
    const byRef = platform ? (assigned[platform] ?? {}) : {}
    const rows: ConnectedRow[] = [...groups.values()]
      .map(({ accountKeys: _keys, ...g }) => {
        // Unmatched rows are one per account, so its assignment names the row's client.
        const ref = !g.mbas.length && g.accounts[0] ? accountRef(g.accounts[0]) : null
        const hit = ref ? byRef[ref.toLowerCase()] : undefined
        return hit ? { ...g, clientName: hit.clientName, assigned: hit } : g
      })
      .map((g) => ({
        ...g,
        mbas: [...g.mbas].sort(),
        accounts: [...g.accounts].sort((a, b) => sortText(accountLabel(a), accountLabel(b))),
        spend: roundMoney2(g.spend),
        fresh: g.lastDay >= from,
      }))
      // Clients A to Z, then delivery on no plan.
      .sort((a, b) =>
        Number(a.mbas.length === 0) - Number(b.mbas.length === 0) ||
        sortText(a.clientName ?? a.mbas[0] ?? accountLabel(a.accounts[0]), b.clientName ?? b.mbas[0] ?? accountLabel(b.accounts[0])),
      )

    const deliveredMbas = new Set(rows.flatMap((r) => r.mbas))
    const deliveredClients = new Set(rows.flatMap((r) => (r.clientName && r.mbas.length ? [r.clientName.toLowerCase()] : [])))
    const gaps = new Map<string, Omit<NotComing, "arriving"> & { lineIds: Set<string> }>()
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
      .map(({ lineIds, ...g }) => ({
        ...g,
        mbas: [...g.mbas].sort(),
        lines: lineIds.size,
        arriving: rows.flatMap((r) =>
          r.assigned && g.clientName && r.assigned.clientName.toLowerCase() === g.clientName.toLowerCase() ? r.accounts.map(accountLabel) : [],
        ),
      }))
      .sort((a, b) => sortText(a.clientName ?? a.mbas[0] ?? "", b.clientName ?? b.mbas[0] ?? ""))

    return { key: def.key, label: def.label, via: def.via, rows, notComing }
  })
}

const text = (v: unknown): string | null => {
  const s = String(v ?? "").trim()
  return s ? s : null
}

/** Sources whose account comes from the row's EID (ad set, ad group or placement) by a lookup. */
export const ENTITY_LOOKUP_SOURCES = ["meta", "tiktok", "pinterest", "reddit", "cm360"] as const
export type EntityLookupSource = (typeof ENTITY_LOOKUP_SOURCES)[number]
/** Per source: EID → ad account id (social) or advertiser name (CM360). A source left out: its lookup failed. */
export type EntityAccounts = Partial<Record<EntityLookupSource, ReadonlyMap<string, string>>>

const isLookupSource = (src: string): src is EntityLookupSource => (ENTITY_LOOKUP_SOURCES as readonly string[]).includes(src)

/**
 * CONNECTED_SQL rows to reads. Google and Microsoft Ads: ACCT is the customer
 * id. DV360: ACCT is the fact's campaign name, which is the advertiser name.
 * Meta, TikTok, Pinterest and Reddit: the account id from `entityAccounts` by
 * the ad set or ad group id (EID). CM360: the advertiser name by placement
 * (EID); manual rows have none. A failed lookup leaves that source's rows
 * with no account. Partner files and Taboola carry none.
 */
export function connectedReadsFromRows(rows: readonly Record<string, unknown>[], entityAccounts: EntityAccounts): ConnectedRead[] {
  return rows.flatMap((r) => {
    const src = text(r.SRC)
    const lastDay = r.LAST_DAY instanceof Date ? r.LAST_DAY.toISOString().slice(0, 10) : text(r.LAST_DAY)?.slice(0, 10)
    if (!src || !lastDay) return []
    const eid = text(r.EID)?.toLowerCase()
    const looked = isLookupSource(src) && eid ? (entityAccounts[src]?.get(eid) ?? null) : null
    const accountId = src === "google_ads" || src === "microsoft_ads" ? text(r.ACCT) : src === "cm360" ? null : looked
    const accountName = src === "dv360" ? text(r.ACCT) : src === "cm360" ? looked : null
    return [{ src, accountId, accountName, mba: text(r.MBA)?.toLowerCase() ?? null, lastDay, rows: Number(r.N) || 0, spend: Number(r.SP) || 0 }]
  })
}

/** The EIDs on each lookup source's rows, for the account lookups. */
export function entityIdsBySource(rows: readonly Record<string, unknown>[]): Record<EntityLookupSource, string[]> {
  const out = Object.fromEntries(ENTITY_LOOKUP_SOURCES.map((s) => [s, new Set<string>()])) as Record<EntityLookupSource, Set<string>>
  for (const r of rows) {
    const src = text(r.SRC)
    const eid = text(r.EID)?.toLowerCase()
    if (src && eid && isLookupSource(src)) out[src].add(eid)
  }
  return Object.fromEntries(ENTITY_LOOKUP_SOURCES.map((s) => [s, [...out[s]]])) as Record<EntityLookupSource, string[]>
}
