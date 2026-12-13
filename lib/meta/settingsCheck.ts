/**
 * Meta ad builder phase 0: the read-only settings check (Luke, Q300, 14 Dec 2026).
 * Pure: takes what the Graph API returned for one ad account and lists the
 * settings that differ from the "Assembled defaults" profile. Client-safe.
 */

import { lineIdTokensInName, mbaTokensInText } from "@/lib/mediaplan/lineIdInName"

export type MetaAccount = { id: string; name?: string; currency?: string }
export type MetaCampaign = { id: string; name?: string; effective_status?: string }
export type MetaAdSet = {
  id: string
  name?: string
  campaign_id?: string
  effective_status?: string
  attribution_spec?: { event_type?: string; window_days?: number }[]
  targeting?: {
    publisher_platforms?: string[]
    geo_locations?: { location_types?: string[] }
    targeting_automation?: { advantage_audience?: number }
  }
}
export type MetaCreative = {
  id?: string
  url_tags?: string
  object_story_spec?: {
    link_data?: { link?: string }
    video_data?: { call_to_action?: { value?: { link?: string } } }
    template_data?: { link?: string }
  }
  asset_feed_spec?: { link_urls?: { website_url?: string }[] }
  degrees_of_freedom_spec?: {
    creative_features_spec?: Record<string, { enroll_status?: string } | undefined>
  }
}
export type MetaAd = { id: string; name?: string; adset_id?: string; effective_status?: string; creative?: MetaCreative }

export type MetaFindingKind =
  | "currency"
  | "enhancements_on"
  | "placements"
  | "advantage_audience"
  | "location_travel"
  | "attribution_mixed"
  | "no_line_id"
  | "no_utm"

export type MetaFinding = {
  kind: MetaFindingKind
  level: "campaign" | "ad_set" | "ad" | "account"
  id: string
  name: string
  detail: string
}

export type MetaSettingsResult = {
  account: MetaAccount
  counts: { campaigns: number; adSets: number; ads: number }
  findings: MetaFinding[]
  /** Set by the server read when a list hit its page limit (C-641). */
  truncated?: boolean
}

export type MetaSettingsAccountResult =
  | { accountRef: string; ok: true; result: MetaSettingsResult }
  | { accountRef: string; ok: false; error: string }

export type MetaSettingsCheckResponse = {
  mbaNumber: string
  checkedAt: string
  /** Why nothing was read: no client on the plan, or no Meta ad account on the client. */
  missing: "client" | "meta_account" | null
  accounts: MetaSettingsAccountResult[]
}

/** Assembled defaults allow Facebook and Instagram only (plan section 5). */
const ALLOWED_PLATFORMS = new Set(["facebook", "instagram"])
const GONE = new Set(["ARCHIVED", "DELETED"])

/** True when a name carries this plan's MBA (as a bare MBA or inside a line id). */
export function nameIsForPlan(name: string | undefined, mbaNumber: string): boolean {
  return mbaTokensInText(name).includes(mbaNumber.trim().toLowerCase())
}

function attributionKey(a: MetaAdSet): string {
  const label: Record<string, string> = { CLICK_THROUGH: "click", VIEW_THROUGH: "view", ENGAGED_VIDEO_VIEW: "engaged view" }
  const parts = (a.attribution_spec ?? []).map((s) => `${s.window_days ?? "?"} day ${label[s.event_type ?? ""] ?? s.event_type ?? "?"}`)
  return parts.sort().join(", ") || "Meta default"
}

function adUrls(c: MetaCreative | undefined): string[] {
  const s = c?.object_story_spec
  return [
    s?.link_data?.link,
    s?.video_data?.call_to_action?.value?.link,
    s?.template_data?.link,
    ...(c?.asset_feed_spec?.link_urls ?? []).map((u) => u.website_url),
  ].filter((u): u is string => !!u)
}

/**
 * Keep the items that belong to the plan: a campaign or ad set whose name
 * carries the MBA, and everything under them. Archived and deleted items are dropped.
 */
export function checkMetaSettings(input: {
  mbaNumber: string
  account: MetaAccount
  campaigns: MetaCampaign[]
  adSets: MetaAdSet[]
  ads: MetaAd[]
  /** Plan currency. The app stays AUD (Q306: a mismatch blocks pushes later). */
  planCurrency?: string
}): MetaSettingsResult {
  const { mbaNumber, account } = input
  const live = <T extends { effective_status?: string }>(x: T) => !GONE.has(String(x.effective_status ?? ""))
  const planCampaignIds = new Set(input.campaigns.filter((c) => live(c) && nameIsForPlan(c.name, mbaNumber)).map((c) => c.id))
  const adSets = input.adSets.filter(
    (a) => live(a) && (planCampaignIds.has(String(a.campaign_id)) || nameIsForPlan(a.name, mbaNumber)),
  )
  const adSetIds = new Set(adSets.map((a) => a.id))
  const ads = input.ads.filter((ad) => live(ad) && adSetIds.has(String(ad.adset_id)))
  const campaignIds = new Set([...planCampaignIds, ...adSets.map((a) => String(a.campaign_id))])

  const findings: MetaFinding[] = []
  const add = (f: MetaFinding) => findings.push(f)
  const nm = (x: { id: string; name?: string }) => x.name || x.id

  const planCurrency = (input.planCurrency ?? "AUD").toUpperCase()
  if (account.currency && account.currency.toUpperCase() !== planCurrency) {
    add({
      kind: "currency",
      level: "account",
      id: account.id,
      name: account.name || account.id,
      detail: `Account currency is ${account.currency}, the plan is ${planCurrency}. Pushes from AV will be blocked for this account.`,
    })
  }

  for (const a of adSets) {
    const platforms = a.targeting?.publisher_platforms
    if (!platforms?.length) {
      add({ kind: "placements", level: "ad_set", id: a.id, name: nm(a), detail: "Advantage+ placements: every placement is on, including Audience Network, Messenger and Threads." })
    } else {
      const extra = platforms.filter((p) => !ALLOWED_PLATFORMS.has(p))
      if (extra.length) add({ kind: "placements", level: "ad_set", id: a.id, name: nm(a), detail: `Placements beyond Facebook and Instagram: ${extra.join(", ")}.` })
    }
    if (a.targeting?.targeting_automation?.advantage_audience === 1) {
      add({ kind: "advantage_audience", level: "ad_set", id: a.id, name: nm(a), detail: "Advantage audience is on: Meta can go beyond the audience set." })
    }
    if (a.targeting?.geo_locations?.location_types?.includes("travel_in")) {
      add({ kind: "location_travel", level: "ad_set", id: a.id, name: nm(a), detail: "Location includes people travelling in the area." })
    }
    if (lineIdTokensInName(a.name).length === 0) {
      add({ kind: "no_line_id", level: "ad_set", id: a.id, name: nm(a), detail: "The name has no plan line id, so pacing cannot place its delivery on a line." })
    }
  }

  const attribution = new Map<string, string[]>()
  for (const a of adSets) {
    const key = attributionKey(a)
    attribution.set(key, [...(attribution.get(key) ?? []), nm(a)])
  }
  if (attribution.size > 1) {
    add({
      kind: "attribution_mixed",
      level: "account",
      id: account.id,
      name: `${adSets.length} ad sets`,
      detail: `Ad sets use ${attribution.size} different attribution settings: ${[...attribution.entries()].map(([k, v]) => `${k} (${v.length})`).join("; ")}.`,
    })
  }

  for (const ad of ads) {
    const features = ad.creative?.degrees_of_freedom_spec?.creative_features_spec ?? {}
    const on = Object.entries(features)
      .filter(([, v]) => v?.enroll_status === "OPT_IN")
      .map(([k]) => k.replace(/_/g, " "))
    if (on.length) add({ kind: "enhancements_on", level: "ad", id: ad.id, name: nm(ad), detail: `Creative enhancements on: ${on.join(", ")}.` })
    const urls = adUrls(ad.creative)
    const tagged = /utm_/i.test(ad.creative?.url_tags ?? "") || urls.some((u) => /utm_/i.test(u))
    if (urls.length && !tagged) add({ kind: "no_utm", level: "ad", id: ad.id, name: nm(ad), detail: "The ad's link has no UTM tags." })
  }

  return {
    account,
    counts: { campaigns: campaignIds.size, adSets: adSets.length, ads: ads.length },
    findings,
  }
}
