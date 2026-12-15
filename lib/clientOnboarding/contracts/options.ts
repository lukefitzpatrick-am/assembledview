/**
 * CC4b (Luke 16 Dec): the contract card's choices. Pure, shared by the card and the fill.
 * - Fee rows come from the app's channel mix (CLIENT_FEE_CHANNELS), grouped Offline, Digital
 *   and Programmatic, each with a fee % and a commission retained %.
 * - Services a to p (Luke's list, as written) plus the template's Paid Search and Paid Social
 *   lines, each ticked in or out of the core scope of work.
 */
import { CLIENT_FEE_CHANNELS } from "@/lib/finance/clientFeeChannels"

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

const groupOf = (g: (typeof CLIENT_FEE_CHANNELS)[number]["group"], mediaType: string): ChannelGroup =>
  g === "programmatic" ? "programmatic" : g === "traditional" || mediaType === "integration" ? "offline" : "digital"

/** Every fee-bearing channel in the app's mix (Production never bills a fee), in group order. */
export const CHANNEL_MIX: ChannelMixRow[] = (["offline", "digital", "programmatic"] as const).flatMap((group) =>
  CLIENT_FEE_CHANNELS.filter((c) => c.feeBearing && groupOf(c.group, c.mediaType) === group).map((c) => ({
    key: c.mediaType,
    label: CONTRACT_NAME[c.mediaType] ?? c.label,
    group,
  })),
)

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

/** One fee row in the agreement: a channel (from the mix, or typed for a custom row) and its rates. */
export type FeeRow = { channel: string; feePct: number | null; commissionPct: number | null }

/**
 * Rows with the same fee and commission become one block ("Television, Radio and Out of Home"),
 * so the agreement does not repeat the same three lines for each channel. Rows with neither are left out.
 */
export function mergeFeeRows(rows: FeeRow[]): { channels: string[]; feePct: number | null; commissionPct: number | null }[] {
  const out: { channels: string[]; feePct: number | null; commissionPct: number | null }[] = []
  for (const r of rows) {
    const fee = r.feePct || null
    const com = r.commissionPct || null
    if (!fee && !com) continue
    const same = out.find((o) => o.feePct === fee && o.commissionPct === com)
    if (same) same.channels.push(r.channel)
    else out.push({ channels: [r.channel], feePct: fee, commissionPct: com })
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
  const whole = Number.isInteger(Math.round(n * 100) / 100) && Math.round(n * 100) % 100 === 0
  return `$${n.toLocaleString("en-AU", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`
}
