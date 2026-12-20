/**
 * CC4b and CC4d (Luke 16 Dec, Q683 to Q689): the contract card's choices. Pure, shared by the card and the fill.
 * - One scope table. Media rows come from the app's channel mix (CLIENT_FEE_CHANNELS) plus two contract-only
 *   rows, grouped Offline, Digital and Programmatic; each ticked row is in scope and can carry an activation
 *   fee % and a yes/no commission retained tick (Q684). Service rows i to p have only the tick.
 * - The scope lines a to h, Paid Search and Paid Social come from the ticked media rows (Q685).
 * - How the agency is paid is a deal type (Q688): activation fee or commission on media, retainer only,
 *   or fixed cost (the client pays the media plan's figures and the agreement shows no fee or commission).
 */
import { CLIENT_FEE_CHANNELS } from "@/lib/finance/clientFeeChannels"
import { toCents } from "@/lib/money"

export type ChannelGroup = "offline" | "digital" | "programmatic"

export const CHANNEL_GROUP_LABEL: Record<ChannelGroup, string> = { offline: "Offline", digital: "Digital", programmatic: "Programmatic" }

/** How a channel is named in the agreement, where the app's short label reads badly in a contract. */
const CONTRACT_NAME: Record<string, string> = {
  ooh: "Out of Home",
  newspaper: "Newspapers",
  socialMedia: "Paid Social Media",
  search: "Paid Search",
  progDisplay: "Programmatic Display",
  progVideo: "Programmatic Video",
  progBvod: "Programmatic BVOD",
  progAudio: "Programmatic Audio",
  progOoh: "Programmatic Out of Home",
}

export type ChannelMixRow = { key: string; label: string; group: ChannelGroup }

/** Q686: scope lines g and h have no channel in the app's mix, so the contract adds them as Offline rows. */
const CONTRACT_ONLY_ROWS: ChannelMixRow[] = [
  { key: "catalogues", label: "Catalogues or inserts", group: "offline" },
  { key: "otherMedia", label: "All other paid media", group: "offline" },
]

const groupOf = (g: (typeof CLIENT_FEE_CHANNELS)[number]["group"], mediaType: string): ChannelGroup =>
  g === "programmatic" ? "programmatic" : g === "traditional" || mediaType === "integration" ? "offline" : "digital"

/** Every fee-bearing channel in the app's mix (Production never bills a fee), in group order. */
export const CHANNEL_MIX: ChannelMixRow[] = (["offline", "digital", "programmatic"] as const).flatMap((group) =>
  CLIENT_FEE_CHANNELS.filter((c) => c.feeBearing && groupOf(c.group, c.mediaType) === group).map((c) => ({
    key: c.mediaType,
    label: CONTRACT_NAME[c.mediaType] ?? c.label,
    group,
  })),
).flatMap((row, i, all) => (row.group === "offline" && all[i + 1]?.group !== "offline" ? [row, ...CONTRACT_ONLY_ROWS] : [row]))

export type ServiceKey =
  | "search" | "social" | "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j" | "k" | "l" | "m" | "n" | "o" | "p"

/** The scope of work lines, in order. Paid Search and Paid Social are the template's own core lines. */
export const SERVICES: { key: ServiceKey; label: string }[] = [
  { key: "search", label: "Paid Search (Google Ads, Bing Ads)" },
  { key: "social", label: "Paid Social Media (Meta, TikTok, LinkedIn, Snapchat)" },
  { key: "a", label: "Direct and Programmatic Buying of Digital Display, Digital Video, Digital Native & Digital Audio" },
  { key: "b", label: "Television" },
  { key: "c", label: "Radio" },
  { key: "d", label: "Out of Home" },
  { key: "e", label: "Print" },
  { key: "f", label: "Cinema" },
  { key: "g", label: "Catalogues or inserts" },
  { key: "h", label: "All Other Paid Media Activities" },
  { key: "i", label: "Social Listening" },
  { key: "j", label: "Organic Social Media Management" },
  { key: "k", label: "Search Engine Optimisation (SEO)" },
  { key: "l", label: "Reporting Dashboard Development" },
  { key: "m", label: "Analytics and Website Tagging" },
  { key: "n", label: "Ad operations" },
  { key: "o", label: "Other related services" },
  { key: "p", label: "EDM platform management and sending" },
]

/** The template's own split: Paid Search and Paid Social in the core scope, the rest outside it. */
export const DEFAULT_IN_SCOPE: ServiceKey[] = ["search", "social"]

export const isServiceKey = (v: unknown): v is ServiceKey => SERVICES.some((s) => s.key === v)

/** Q685: the scope line each media row belongs to. A typed row, or a key not listed, is "All Other Paid Media Activities". */
const SERVICE_OF_CHANNEL: Record<string, ServiceKey> = {
  search: "search",
  socialMedia: "social",
  digiDisplay: "a",
  digiAudio: "a",
  digiVideo: "a",
  bvod: "a",
  progDisplay: "a",
  progVideo: "a",
  progBvod: "a",
  progAudio: "a",
  television: "b",
  radio: "c",
  ooh: "d",
  progOoh: "d",
  newspaper: "e",
  magazines: "e",
  cinema: "f",
  catalogues: "g",
}
export const serviceOfChannel = (key: string | null | undefined): ServiceKey => SERVICE_OF_CHANNEL[key ?? ""] ?? "h"

/** Service rows i to p: in or out of scope, no fee (Q683 table). */
export const SERVICE_ROWS = SERVICES.filter((x) => "ijklmnop".includes(x.key) && x.key.length === 1)

/** The scope lines in the agreement: from the ticked media rows plus the ticked service rows. */
export function scopeOf(rows: { key?: string | null }[], services: ServiceKey[]): ServiceKey[] {
  const keys = new Set<ServiceKey>([...rows.map((r) => serviceOfChannel(r.key)), ...services.filter((k) => SERVICE_ROWS.some((x) => x.key === k))])
  return SERVICES.map((x) => x.key).filter((k) => keys.has(k))
}

/** Q688: how the agency is paid. "fees" = activation fee and or commission retained per channel. */
export type Pricing = "fees" | "retainer_only" | "fixed_cost"

/**
 * One in-scope media row in the agreement: a channel (from the mix by key, or typed with no key),
 * its activation fee % and whether commission is retained (Q684: a yes or no, no %).
 */
export type FeeRow = { channel: string; key?: string | null; feePct: number | null; commission: boolean }

/**
 * Rows with the same fee and commission become one block ("Television, Radio and Out of Home"),
 * so the agreement does not repeat the same lines for each channel. Rows with neither are left out.
 */
export function mergeFeeRows(rows: FeeRow[]): { channels: string[]; feePct: number | null; commission: boolean }[] {
  const out: { channels: string[]; feePct: number | null; commission: boolean }[] = []
  for (const r of rows) {
    const fee = r.feePct || null
    if (!fee && !r.commission) continue
    const same = out.find((o) => o.feePct === fee && o.commission === r.commission)
    if (same) same.channels.push(r.channel)
    else out.push({ channels: [r.channel], feePct: fee, commission: r.commission })
  }
  return out
}

/** "A", "A and B", "A, B and C". */
export const listWords = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/** A retainer, and its performance related incentive payment (PRIP) if part of it is held at risk. */
export type RetainerTerms = {
  /** Dollars a month, ex GST. */
  monthlyFee: number
  /** Percent of the monthly fee held at risk as the PRIP; 0 or null = no PRIP. */
  atRiskPct: number | null
  /** Share of the PRIP paid on client satisfaction (NPS); the rest is business objectives. */
  npsSharePct: number
  /** NPS score at or above which the satisfaction share is paid. */
  npsMin: number
  /** Business objectives written into the agreement; empty = agreed at briefing. */
  kpis: string[]
}

/** "$15,100" (cents kept only when there are any). */
export function money(n: number): string {
  const whole = Number.isFinite(n) && toCents(n) % 100 === 0
  return `$${n.toLocaleString("en-AU", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`
}

/** What the card's "The agreement will say" panel needs (option 3, Q683). */
export type SummaryInput = {
  legalName: string
  abn: string
  address: string
  startDate: string
  termYears: number | null
  noticeDays: number | null
  paymentDays: number | null
  pricing: Pricing
  feeRows: FeeRow[]
  services: ServiceKey[]
  retainer: RetainerTerms | null
  auditRights: boolean
  rollover: boolean
  rolloverDays: number | null
  otherTerms: string[]
}

const PRICING_LINE: Record<Exclude<Pricing, "fees">, string> = {
  retainer_only: "No activation fee and no commission retained on media: the retainer is the Agency's whole payment.",
  fixed_cost: "Media is charged at the fixed cost in each approved media plan, which includes the Agency's charges. The agreement shows no fee or commission.",
}

/**
 * The agreement in plain words, as the person builds it, and what is still missing before
 * the draft is worth making. Plain words only: the Word file's clauses are fill.ts's.
 */
export function agreementSummary(c: SummaryInput): { parts: { title: string; text: string }[]; missing: string[] } {
  const scope = scopeOf(c.feeRows, c.services)
  const label = (k: ServiceKey) => SERVICES.find((x) => x.key === k)!.label
  const parts: { title: string; text: string }[] = []
  parts.push({ title: "Scope of work", text: scope.length ? `${listWords(scope.map(label))}. Everything else is outside the scope and needs a fee agreed in writing.` : "Nothing ticked yet." })
  if (c.pricing === "fees") {
    const blocks = mergeFeeRows(c.feeRows)
    const none = c.feeRows.filter((r) => !r.feePct && !r.commission).map((r) => r.channel)
    const lines = blocks.map((b) => {
      const what = [b.feePct ? `an activation fee of ${b.feePct}%` : "", b.commission ? "agency commission retained" : ""].filter(Boolean).join(" and ")
      return `${listWords(b.channels)}: ${what}.`
    })
    if (none.length) lines.push(`${listWords(none)}: in scope, no fee or commission.`)
    parts.push({ title: "Media fees", text: lines.join(" ") || "No rates yet." })
  } else parts.push({ title: c.pricing === "fixed_cost" ? "Media costs" : "Media fees", text: PRICING_LINE[c.pricing] })
  if (c.retainer) {
    const r = c.retainer
    const risk = r.atRiskPct ?? 0
    parts.push({
      title: "Retainer",
      text: `${money(r.monthlyFee)} a month ex GST.${risk > 0 ? ` ${risk}% held at risk as a performance payment: ${r.npsSharePct}% on client satisfaction (NPS ${r.npsMin} or more), the rest on business objectives, checked quarterly.` : ""}`,
    })
  }
  const terms = [
    c.termYears ? `${c.termYears} year${c.termYears === 1 ? "" : "s"} from ${c.startDate ? c.startDate.split("-").reverse().join("/") : "the start date"}` : "",
    c.noticeDays ? `${c.noticeDays} days notice` : "",
    c.paymentDays ? `payment in ${c.paymentDays} days` : "",
    c.auditRights ? "client audit rights" : "no audit clause",
    c.rollover ? `rolls over unless ${c.rolloverDays ?? 90} days notice is given` : "no automatic rollover",
  ].filter(Boolean)
  parts.push({ title: "Terms", text: `${terms.join(", ")}.${c.otherTerms.length ? ` Plus ${c.otherTerms.length} other agreed term${c.otherTerms.length === 1 ? "" : "s"}.` : ""}` })
  const missing: string[] = []
  if (!c.legalName.trim()) missing.push("client legal name")
  if (!c.abn.trim()) missing.push("ABN")
  if (!c.address.trim()) missing.push("client address")
  if (!c.paymentDays) missing.push("payment days")
  if (!scope.length) missing.push("a channel or service in scope")
  if (c.pricing === "fees" && !c.feeRows.some((r) => r.feePct || r.commission)) missing.push("an activation fee or commission retained on at least one channel")
  if (c.pricing === "retainer_only" && !c.retainer) missing.push("the retainer's monthly fee")
  return { parts, missing }
}
