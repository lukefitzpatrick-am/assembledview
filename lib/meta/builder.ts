/**
 * Meta ad builder phase 1 (Luke, Q300-313 and Q753-756, 16 Dec 2026): the build a
 * person makes in AV before anything goes to Meta. Pure and client-safe.
 *
 * Structure is a human choice (Q305): one plan line can have several campaigns
 * and ad sets. Each ad set points at exactly one plan line, so its name ends in
 * that line id and pacing still adds up per line.
 */

import { composeName } from "@/lib/naming/compose"
import { getTemplate, PICKLISTS } from "@/lib/naming/templates"

/** The "Assembled defaults" profile (plan section 5, Q753). AJ reviews it in AV. */
export type MetaSettings = {
  /** Positions AV sends; nothing else is on. */
  placements: string[]
  advantageAudience: boolean
  attribution: "7d_click_1d_view" | "7d_click" | "1d_click" | "1d_click_1d_view"
  locationTypes: "home_recent" | "home"
  bidStrategy: "LOWEST_COST_WITHOUT_CAP" | "COST_CAP"
  urlTags: string
}

export const PLACEMENT_OPTIONS = [
  "facebook_feed",
  "facebook_story",
  "facebook_reels",
  "instagram_stream",
  "instagram_story",
  "instagram_reels",
  "instagram_explore",
  "audience_network",
  "messenger",
  "threads",
] as const

export const ASSEMBLED_DEFAULTS: MetaSettings = {
  placements: ["facebook_feed", "facebook_story", "facebook_reels", "instagram_stream", "instagram_story", "instagram_reels"],
  advantageAudience: false,
  attribution: "7d_click_1d_view",
  locationTypes: "home_recent",
  bidStrategy: "LOWEST_COST_WITHOUT_CAP",
  urlTags: "utm_source=facebook&utm_medium=cpc&utm_campaign={{campaign.name}}&utm_content={{ad.name}}",
}

export const CTA_OPTIONS = ["LEARN_MORE", "SHOP_NOW", "SIGN_UP", "BOOK_NOW", "CONTACT_US", "DOWNLOAD", "GET_OFFER", "ORDER_NOW", "WATCH_MORE", "NO_BUTTON"] as const

export type BuildCampaign = { key: string; platformCode: string; objective: string; timing: string; custom: string }
export type BuildAdSet = {
  key: string
  campaignKey: string
  lineItemId: string
  geo: string
  custom: string
  budgetCents: number
  start: string
  end: string
  /** Settings that differ from the profile for this ad set; needs a reason. */
  settings?: Partial<MetaSettings>
  overrideReason?: string
}
export type BuildAd = {
  key: string
  adType: string
  content: string
  date: string
  primaryText: string
  headline: string
  description: string
  cta: string
  url: string
  adSetKeys: string[]
}
export type BuildSpec = { campaigns: BuildCampaign[]; adSets: BuildAdSet[]; ads: BuildAd[] }

/** A Meta line on the published plan. */
export type PlanMetaLine = {
  lineItemId: string
  platformCode: string
  targeting: string
  /** Planned delivery media, the pacing basis (burstAmounts via plannedExpectedLineFromFields). */
  netMediaCents: number
  start: string
  end: string
}
export type PlanGlobalsLite = { client: string; campaign: string }

export const META_SOCIAL_CODES = new Set(["fbig", "fb", "ig"])

let keySeq = 0
export function newKey(prefix: string): string {
  keySeq += 1
  return `${prefix}${Date.now().toString(36)}${keySeq}`
}

/** "fy27q3" from a start date (July starts the financial year). */
export function fyQuarter(isoDate: string): string {
  const [y, m] = isoDate.split("-").map(Number)
  if (!y || !m) return ""
  const fy = (m >= 7 ? y + 1 : y) % 100
  const q = Math.floor(((m + 5) % 12) / 3) + 1
  return `fy${String(fy).padStart(2, "0")}q${q}`
}

/** A first structure to edit (Q305): one campaign per platform code, one ad set per line. */
export function seedSpec(lines: PlanMetaLine[]): BuildSpec {
  const campaigns: BuildCampaign[] = []
  const adSets: BuildAdSet[] = []
  for (const line of lines) {
    let c = campaigns.find((x) => x.platformCode === line.platformCode)
    if (!c) {
      c = { key: newKey("c"), platformCode: line.platformCode, objective: "awareness", timing: fyQuarter(line.start), custom: "" }
      campaigns.push(c)
    }
    adSets.push({
      key: newKey("s"),
      campaignKey: c.key,
      lineItemId: line.lineItemId,
      geo: "au",
      custom: "",
      budgetCents: line.netMediaCents,
      start: line.start,
      end: line.end,
    })
  }
  return { campaigns, adSets, ads: [] }
}

function tryName(platformLevel: string, values: Record<string, string>): { name: string } | { error: string } {
  const template = getTemplate("meta", platformLevel)
  if (!template) return { error: `No naming rule for ${platformLevel}` }
  try {
    return { name: composeName(template, values) }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

export type BuildNames = { campaigns: Record<string, string>; adSets: Record<string, string>; ads: Record<string, string>; errors: Record<string, string> }

/** Names from the naming rules (lib/naming, master file NR7). Nobody types a name. */
export function buildNames(spec: BuildSpec, globals: PlanGlobalsLite, lines: PlanMetaLine[]): BuildNames {
  const out: BuildNames = { campaigns: {}, adSets: {}, ads: {}, errors: {} }
  const put = (bucket: Record<string, string>, key: string, r: { name: string } | { error: string }) => {
    if ("name" in r) bucket[key] = r.name
    else out.errors[key] = r.error
  }
  for (const c of spec.campaigns) {
    put(out.campaigns, c.key, tryName("campaign", { platform_code: c.platformCode, client: globals.client, campaign: globals.campaign, timing: c.timing, objective: c.objective, custom: c.custom }))
  }
  for (const s of spec.adSets) {
    const line = lines.find((l) => l.lineItemId === s.lineItemId)
    const campaignName = out.campaigns[s.campaignKey]
    if (!campaignName) {
      out.errors[s.key] = "Its campaign has no name yet"
      continue
    }
    put(out.adSets, s.key, tryName("ad_set", { campaign_name: campaignName, geo: s.geo, targeting: line?.targeting || "broad", custom: s.custom, line_item_id: s.lineItemId }))
  }
  for (const a of spec.ads) put(out.ads, a.key, tryName("ad", { ad_type: a.adType, content: a.content, date: a.date }))
  return out
}

/** A spreadsheet reads a cell starting like this as a formula (CSV injection). */
export function startsLikeFormula(s: string): boolean {
  return /^[=+@\t\r]/.test(s)
}

export type BuildIssue = { level: "error" | "warning"; key: string; message: string }

const LIMITS = { primaryText: 125, headline: 40, description: 30 } as const

/** Checks before a download (and, later, a push). Errors block; warnings show. */
export function checkBuild(spec: BuildSpec, lines: PlanMetaLine[], names: BuildNames): BuildIssue[] {
  const issues: BuildIssue[] = []
  const err = (key: string, message: string) => issues.push({ level: "error", key, message })
  const warn = (key: string, message: string) => issues.push({ level: "warning", key, message })

  for (const [key, message] of Object.entries(names.errors)) err(key, `Name: ${message}`)
  for (const c of spec.campaigns) {
    if (!spec.adSets.some((s) => s.campaignKey === c.key)) warn(c.key, "Campaign has no ad sets")
    if (!PICKLISTS.meta_objectives.includes(c.objective)) err(c.key, "Pick an objective")
  }
  const byLine = new Map<string, number>()
  for (const s of spec.adSets) {
    const line = lines.find((l) => l.lineItemId === s.lineItemId)
    if (!line) {
      err(s.key, "Pick the plan line this ad set belongs to")
      continue
    }
    byLine.set(s.lineItemId, (byLine.get(s.lineItemId) ?? 0) + s.budgetCents)
    if (!(s.budgetCents > 0)) err(s.key, "Budget must be more than $0")
    if (!s.start || !s.end || s.start > s.end) err(s.key, "Dates are missing or end before they start")
    else if (s.start < line.start || s.end > line.end) warn(s.key, `Dates go outside the plan line (${line.start} to ${line.end})`)
    if (s.settings && Object.keys(s.settings).length > 0 && !s.overrideReason?.trim()) err(s.key, "Give a reason for changing Assembled defaults")
    if (!spec.ads.some((a) => a.adSetKeys.includes(s.key))) warn(s.key, "Ad set has no ads")
  }
  for (const [lineItemId, cents] of byLine) {
    const line = lines.find((l) => l.lineItemId === lineItemId)!
    if (cents > line.netMediaCents) {
      warn(lineItemId, `Ad sets on ${lineItemId} add up to more than the line's planned media`)
    }
  }
  for (const a of spec.ads) {
    if ([a.primaryText, a.headline, a.description, a.content].some(startsLikeFormula)) {
      err(a.key, "Text can't start with =, +, @ or a tab (spreadsheets read it as a formula)")
    }
    if (!a.adSetKeys.some((k) => spec.adSets.some((s) => s.key === k))) err(a.key, "Tick at least one ad set")
    if (!a.primaryText.trim()) err(a.key, "Primary text is empty")
    if (!a.headline.trim()) err(a.key, "Headline is empty")
    if (!/^https:\/\/[^\s]+\.[^\s]+/.test(a.url.trim())) err(a.key, "Link must be a full https:// address")
    for (const field of ["primaryText", "headline", "description"] as const) {
      if (a[field].length > LIMITS[field]) warn(a.key, `${field === "primaryText" ? "Primary text" : field === "headline" ? "Headline" : "Description"} is over ${LIMITS[field]} characters, Meta may cut it`)
    }
  }
  return issues
}

/**
 * Plan changes after a build was saved (Q756): ad sets whose line's dates moved
 * or whose line is gone. Flagged only; the person accepts the new figures.
 */
export function planDrift(
  spec: BuildSpec,
  lines: PlanMetaLine[],
  savedVersion?: number | null,
  currentVersion?: number,
): { key: string; message: string }[] {
  const out: { key: string; message: string }[] = []
  if (savedVersion != null && currentVersion != null && savedVersion !== currentVersion) {
    out.push({ key: "version", message: `The build was saved against version ${savedVersion}; version ${currentVersion} is now published. Check budgets against the plan` })
  }
  for (const s of spec.adSets) {
    const line = lines.find((l) => l.lineItemId === s.lineItemId)
    if (!line) out.push({ key: s.key, message: `Line ${s.lineItemId} is no longer on the published plan` })
    else if (s.start < line.start || s.end > line.end) out.push({ key: s.key, message: `Line ${s.lineItemId} now runs ${line.start} to ${line.end}` })
  }
  return out
}

/** Ad set settings: the profile, then the ad set's own changes. */
export function effectiveSettings(profile: MetaSettings, adSet: BuildAdSet): MetaSettings {
  return { ...profile, ...(adSet.settings ?? {}) }
}

function csvCell(v: string | number): string {
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Dollars with two decimals from cents, for the sheet. */
function dollars(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2)
}

/**
 * Meta Ads Manager bulk import sheet (Q755): one row per ad, everything paused.
 * shortcut: column headers follow Meta's export format as far as known (C-776);
 * confirm against an export from Ads Manager before relying on every column.
 */
export function bulkSheetCsv(spec: BuildSpec, names: BuildNames, profile: MetaSettings): string {
  const header = [
    "Campaign Name", "Campaign Status", "Campaign Objective", "Buying Type",
    "Ad Set Name", "Ad Set Run Status", "Ad Set Lifetime Budget", "Ad Set Time Start", "Ad Set Time Stop",
    "Ad Name", "Ad Status", "Body", "Title", "Link Description", "Link", "Call to Action", "URL Tags",
  ]
  const rows: (string | number)[][] = [header]
  for (const a of spec.ads) {
    for (const s of spec.adSets.filter((x) => a.adSetKeys.includes(x.key))) {
      const c = spec.campaigns.find((x) => x.key === s.campaignKey)
      if (!c) continue
      const settings = effectiveSettings(profile, s)
      rows.push([
        names.campaigns[c.key] ?? "", "PAUSED", c.objective, "AUCTION",
        names.adSets[s.key] ?? "", "PAUSED", dollars(s.budgetCents), s.start, s.end,
        names.ads[a.key] ?? "", "PAUSED", a.primaryText, a.headline, a.description, a.url.trim(), a.cta, settings.urlTags,
      ])
    }
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n"
}

/** Trust boundary: a saved spec from the browser. Returns null when the shape is wrong. */
export function parseBuildSpec(raw: unknown): BuildSpec | null {
  const o = raw as BuildSpec | null
  if (!o || !Array.isArray(o.campaigns) || !Array.isArray(o.adSets) || !Array.isArray(o.ads)) return null
  const isObj = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v)
  if (![...o.campaigns, ...o.adSets, ...o.ads].every(isObj)) return null
  const str = (v: unknown, max = 1000) => typeof v === "string" && v.length <= max
  const date = (v: unknown) => typeof v === "string" && (v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v))
  const okCampaign = (c: BuildCampaign) => str(c.key, 64) && str(c.platformCode, 10) && str(c.objective, 40) && str(c.timing, 20) && str(c.custom, 80)
  const okAdSet = (s: BuildAdSet) =>
    str(s.key, 64) && str(s.campaignKey, 64) && str(s.lineItemId, 64) && str(s.geo, 40) && str(s.custom, 80) &&
    Number.isSafeInteger(s.budgetCents) && s.budgetCents >= 0 && date(s.start) && date(s.end) &&
    (s.settings === undefined ||
      (isObj(s.settings) &&
        Object.keys(s.settings).every((k) => Object.hasOwn(ASSEMBLED_DEFAULTS, k)) &&
        parseMetaSettings({ ...ASSEMBLED_DEFAULTS, ...s.settings }) !== null)) &&
    (s.overrideReason === undefined || str(s.overrideReason, 500))
  const okAd = (a: BuildAd) =>
    str(a.key, 64) && str(a.adType, 40) && str(a.content, 80) && str(a.date, 20) && str(a.primaryText) &&
    str(a.headline, 255) && str(a.description, 255) && (CTA_OPTIONS as readonly string[]).includes(a.cta) && str(a.url, 2000) &&
    Array.isArray(a.adSetKeys) && a.adSetKeys.length <= 200 && a.adSetKeys.every((k) => str(k, 64))
  const ok = o.campaigns.length <= 50 && o.adSets.length <= 200 && o.ads.length <= 500 &&
    o.campaigns.every(okCampaign) && o.adSets.every(okAdSet) && o.ads.every(okAd)
  const keys = [...o.campaigns, ...o.adSets, ...o.ads].map((x) => x.key)
  if (!ok || new Set(keys).size !== keys.length) return null
  // Rebuild from known fields only: nothing else the browser sent is stored.
  return {
    campaigns: o.campaigns.map((c) => ({ key: c.key, platformCode: c.platformCode, objective: c.objective, timing: c.timing, custom: c.custom })),
    adSets: o.adSets.map((s) => ({
      key: s.key, campaignKey: s.campaignKey, lineItemId: s.lineItemId, geo: s.geo, custom: s.custom,
      budgetCents: s.budgetCents, start: s.start, end: s.end,
      ...(s.settings && Object.keys(s.settings).length
        ? { settings: { ...s.settings } } // keys and values checked above
        : {}),
      ...(s.overrideReason !== undefined ? { overrideReason: s.overrideReason } : {}),
    })),
    ads: o.ads.map((a) => ({
      key: a.key, adType: a.adType, content: a.content, date: a.date, primaryText: a.primaryText, headline: a.headline,
      description: a.description, cta: a.cta, url: a.url, adSetKeys: [...new Set(a.adSetKeys)],
    })),
  }
}

/** Trust boundary for the profile. */
export function parseMetaSettings(raw: unknown): MetaSettings | null {
  const o = raw as MetaSettings | null
  if (!o || typeof o !== "object") return null
  const ok =
    Array.isArray(o.placements) && o.placements.every((p) => (PLACEMENT_OPTIONS as readonly string[]).includes(p)) &&
    typeof o.advantageAudience === "boolean" &&
    ["7d_click_1d_view", "7d_click", "1d_click", "1d_click_1d_view"].includes(o.attribution) &&
    ["home_recent", "home"].includes(o.locationTypes) &&
    ["LOWEST_COST_WITHOUT_CAP", "COST_CAP"].includes(o.bidStrategy) &&
    typeof o.urlTags === "string" && o.urlTags.length <= 500 && !startsLikeFormula(o.urlTags)
  return ok
    ? { placements: o.placements, advantageAudience: o.advantageAudience, attribution: o.attribution, locationTypes: o.locationTypes, bidStrategy: o.bidStrategy, urlTags: o.urlTags }
    : null
}
