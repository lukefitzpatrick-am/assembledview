/**
 * Unmapped delivery (DATA-1, structural): the last 30 days of platform delivery,
 * across every warehouse pacing fact, that attaches to no published plan line.
 *
 * Same rule as the CM360 placements list: the resolved line id is an active
 * LINE_ITEM_LABEL_MAP override first, then the fact stamp, and it is unmapped
 * when that id is blank or not in MART.XANO_LINE_ITEMS_SNAPSHOT. The SQL
 * fragments come from ./unmappedPlacements, so there is one copy of the rule.
 *
 * Each row carries what a planner should do about it:
 *   relabel   the name carries a published line id that the warehouse id does not
 *   add_line  it carries a plan-style id (or an MBA) with no published line: add the
 *             line to the plan and republish, or relabel to the right line
 *   rename    no line id or MBA at all: put the line id in the platform name, or
 *             relabel by hand
 *
 * Pure apart from the injected query function. No server-only, no Snowflake
 * import: the route passes querySnowflake in. Types are imported by the client.
 */
import { daysBetweenISO } from "@/lib/dates/civil"
import { formatMoney } from "@/lib/format/money"
import { roundMoney2 } from "@/lib/money/cents"
import {
  legacyLineIdReason,
  lineIdInName,
  parseMatchLineId,
  sameNumberCandidates,
} from "@/lib/pacing/relabel/match/rules"
import { lineIdTokensInName, mbaTokensInText, publishedLineIdInName } from "@/lib/mediaplan/lineIdInName"
import { isCm360Channel } from "@/lib/pacing/relabel/shared/channels"
import { suggestedMbaFromCampaignName } from "./suggestedMbaFromCampaignName"
import {
  labelMapJoinSql,
  labelMapOneCteSql,
  resolvedLineIdSql,
  resolvedLineIsUnmappedSql,
  type UnmappedPlacementQueryFn,
} from "./unmappedPlacements"

export const UNMAPPED_DELIVERY_WINDOW_DAYS = 30
/** Upper bound on ids checked against the published snapshot in one query. */
const MAX_LOOKUP_IDS = 500

/** `match`: an old id with candidate lines; the Match tab decides, because it checks for duplicates. */
export type UnmappedSuggestionKind = "relabel" | "match" | "add_line" | "rename"

export type UnmappedSuggestion = {
  kind: UnmappedSuggestionKind
  /** Lower case MBA, or a client stem from the campaign prefix (upper case), or null. */
  mba: string | null
  /** For relabel: the published target. For match and add_line: the id that is not on the plan. */
  lineItemId: string | null
  action: string
}

export type UnmappedDeliveryRow = {
  /** Snowflake CHANNEL, e.g. "Social - Meta". */
  channel: string
  /** PLATFORM_LINE_ITEM_ID: what relabel preview and apply take as the entity. */
  platformEntityId: string
  name: string
  campaignName: string
  /** Search customer id; null for channels whose fact has no account column. */
  account: string | null
  firstDate: string
  lastDate: string
  spend: number
  impressions: number
  /** The resolved line id today (map, then fact), lower case; null when blank. */
  currentLineItemId: string | null
  suggestion: UnmappedSuggestion
}

export type UnmappedChannelSummary = {
  channel: string
  entities: number
  spend: number
  impressions: number
}

const FACT_PACING = "ASSEMBLEDVIEW.MART.PACING_FACT"
const FACT_SOCIAL = "ASSEMBLEDVIEW.MART.SOCIAL_PACING_FACT"
const FACT_SEARCH = "ASSEMBLEDVIEW.MART.SEARCH_PACING_FACT"

function factSelect(args: {
  table: string
  nameExpr: string
  accountExpr: string
  where: string
}): string {
  return `
      SELECT
        f.CHANNEL AS CH,
        CAST(f.DATE_DAY AS DATE) AS D,
        TRIM(CAST(f.PLATFORM_LINE_ITEM_ID AS VARCHAR)) AS PID,
        ${args.nameExpr} AS NM,
        TRIM(CAST(f.CAMPAIGN_NAME AS VARCHAR)) AS CN,
        ${args.accountExpr} AS ACCT,
        f.AMOUNT_SPENT AS SP,
        f.IMPRESSIONS AS IM,
        ${resolvedLineIdSql("f", "m")} AS RID
      FROM ${args.table} f
      ${labelMapJoinSql("f", "m")}
      WHERE CAST(f.DATE_DAY AS DATE) >= DATEADD(day, -?, CURRENT_DATE())${args.where}`
}

const ENTITY_NAME =
  "COALESCE(NULLIF(TRIM(CAST(f.ENTITY_NAME AS VARCHAR)), ''), NULLIF(TRIM(CAST(f.LINE_ITEM_NAME AS VARCHAR)), ''), TRIM(CAST(f.PLATFORM_LINE_ITEM_ID AS VARCHAR)))"

/**
 * One row per (channel, platform entity) with unmapped delivery in the window.
 * Three binds, all the window in days (one per fact).
 */
export function buildUnmappedDeliverySql(): string {
  return `
    WITH ${labelMapOneCteSql()},
    raw AS (${factSelect({
      table: FACT_PACING,
      nameExpr: ENTITY_NAME,
      accountExpr: "CAST(NULL AS VARCHAR)",
      where: "\n        AND f.CHANNEL NOT ILIKE 'Social%'",
    })}
      UNION ALL${factSelect({
        table: FACT_SOCIAL,
        nameExpr: ENTITY_NAME,
        accountExpr: "CAST(NULL AS VARCHAR)",
        where: "",
      })}
      UNION ALL${factSelect({
        table: FACT_SEARCH,
        nameExpr: "COALESCE(NULLIF(TRIM(CAST(f.LINE_ITEM_NAME AS VARCHAR)), ''), TRIM(CAST(f.CAMPAIGN_NAME AS VARCHAR)))",
        accountExpr: "NULLIF(TRIM(CAST(f.CUSTOMER_ID AS VARCHAR)), '')",
        where: "",
      })}
    ),
    unmapped AS (
      SELECT * FROM raw r
      WHERE r.PID IS NOT NULL AND r.PID <> ''
        AND ${resolvedLineIsUnmappedSql("r.RID")}
    )
    SELECT
      CH AS CHANNEL,
      PID AS PLATFORM_LINE_ITEM_ID,
      MAX_BY(NM, D) AS NAME,
      MAX_BY(CN, D) AS CAMPAIGN_NAME,
      MAX_BY(ACCT, D) AS ACCOUNT,
      MAX_BY(RID, D) AS RESOLVED_LINE_ITEM_ID,
      MIN(D) AS FIRST_DATE,
      MAX(D) AS LAST_DATE,
      SUM(COALESCE(SP, 0)) AS SPEND,
      SUM(COALESCE(IM, 0)) AS IMPRESSIONS
    FROM unmapped
    GROUP BY CH, PID
    HAVING SUM(COALESCE(SP, 0)) <> 0 OR SUM(COALESCE(IM, 0)) <> 0
    ORDER BY SPEND DESC, IMPRESSIONS DESC, CH, PID
  `
}

function asIsoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (value && typeof value === "object" && "toISOString" in value) {
    return String((value as { toISOString: () => string }).toISOString()).slice(0, 10)
  }
  return String(value ?? "").slice(0, 10)
}

function blankToNull(value: unknown): string | null {
  const s = String(value ?? "").trim()
  return s ? s : null
}

type RawRow = Omit<UnmappedDeliveryRow, "suggestion">

export function mapUnmappedDeliveryRow(row: Record<string, unknown>): RawRow {
  const current = blankToNull(row.RESOLVED_LINE_ITEM_ID)
  return {
    channel: String(row.CHANNEL ?? ""),
    platformEntityId: String(row.PLATFORM_LINE_ITEM_ID ?? ""),
    name: String(row.NAME ?? row.PLATFORM_LINE_ITEM_ID ?? ""),
    campaignName: String(row.CAMPAIGN_NAME ?? ""),
    account: blankToNull(row.ACCOUNT),
    firstDate: asIsoDate(row.FIRST_DATE),
    lastDate: asIsoDate(row.LAST_DATE),
    spend: roundMoney2(Number(row.SPEND) || 0),
    impressions: Number(row.IMPRESSIONS) || 0,
    currentLineItemId: current ? current.toLowerCase() : null,
  }
}

/** What the platform calls the thing a planner renames. */
export function platformNameLabel(channel: string): string {
  const c = channel.toLowerCase()
  if (c.startsWith("social")) return "ad set"
  if (c.includes("pmax")) return "asset group"
  if (c.startsWith("search") || c.startsWith("shopping")) return "ad group"
  if (c.includes("cm360")) return "placement"
  return "line item"
}

/** MBA-shaped tokens in free text (e.g. PGAAUS015), lower case, in order. Any MBA length. */
export { mbaTokensInText }

export type PublishedLookup = {
  /** Published line ids, lower case. */
  lineIds: ReadonlySet<string>
  /** MBAs with at least one published line, lower case. */
  mbas: ReadonlySet<string>
  /** Published lines of the MBAs a legacy id names: line id and plan `line_channel`, lower case. */
  linesByMba: ReadonlyMap<string, readonly { lineItemId: string; lineChannel: string }[]>
}



/** Pure: what to do about one unmapped entity. */
export function suggestUnmappedFix(row: RawRow, published: PublishedLookup): UnmappedSuggestion {
  const label = platformNameLabel(row.channel)
  const current = row.currentLineItemId
  const publishedInName = publishedLineIdInName(row.name, published.lineIds) ?? publishedLineIdInName(row.campaignName, published.lineIds)
  const nameId = publishedInName ?? lineIdInName(row.name) ?? lineIdInName(row.campaignName)

  if (publishedInName && publishedInName !== current) {
    return {
      kind: "relabel",
      mba: parseMatchLineId(nameId)?.mba ?? null,
      lineItemId: nameId,
      action: `The ${label} name carries ${nameId}, a published line. Relabel it to that line.`,
    }
  }

  const planStyle = (current && parseMatchLineId(current) ? current : null) ?? nameId
  if (planStyle) {
    const mba = parseMatchLineId(planStyle)?.mba ?? null
    const why = legacyLineIdReason(planStyle)
    const targets = why
      ? sameNumberCandidates(row.channel, planStyle, (mba && published.linesByMba.get(mba)) || []).map((l) => l.lineItemId)
      : []
    // Only CM360 with no spend is safe to pre-fill. Other delivery may duplicate an entity already on
    // the line (RL2), and the 30-day spend here cannot rule out earlier spend; only Match checks that.
    if (targets.length === 1 && !(row.spend > 0) && isCm360Channel(row.channel)) {
      return {
        kind: "relabel",
        mba,
        lineItemId: targets[0]!,
        action: `${why}. The only published line with the same MBA, number and channel is ${targets[0]}. Relabel it to that line.`,
      }
    }
    if (targets.length > 0) {
      return {
        kind: "match",
        mba,
        lineItemId: planStyle,
        action: `${why}. ${targets.join(" or ")} ${targets.length === 1 ? "has" : "have"} the same MBA, number and channel. Check it on the Match tab for ${mba}, which flags delivery already counted on a line, and relabel there.`,
      }
    }
    return {
      kind: "add_line",
      mba,
      lineItemId: planStyle,
      action: `${planStyle} is not a published line${mba ? ` on ${mba}` : ""}. Add the line to the plan and republish, or relabel it to the right line.`,
    }
  }

  const tokenMba = [...mbaTokensInText(row.name), ...mbaTokensInText(row.campaignName)].find((t) => published.mbas.has(t))
  if (tokenMba) {
    return {
      kind: "add_line",
      mba: tokenMba,
      lineItemId: null,
      action: `Names ${tokenMba} but no line id. Add the line id to the ${label} name in the platform, or relabel it to a ${tokenMba} line.`,
    }
  }

  const stem = suggestedMbaFromCampaignName(row.campaignName)
  return {
    kind: "rename",
    mba: stem,
    lineItemId: null,
    action: `No line id or MBA in the name. Add the plan line id to the ${label} name in the platform, or relabel it by hand.`,
  }
}

/** Per channel totals, largest spend first. */
export function summariseUnmappedDelivery(rows: readonly Pick<UnmappedDeliveryRow, "channel" | "spend" | "impressions">[]): UnmappedChannelSummary[] {
  const by = new Map<string, UnmappedChannelSummary>()
  for (const row of rows) {
    const s = by.get(row.channel) ?? { channel: row.channel, entities: 0, spend: 0, impressions: 0 }
    s.entities += 1
    s.spend = roundMoney2(s.spend + row.spend)
    s.impressions += row.impressions
    by.set(row.channel, s)
  }
  return [...by.values()].sort((a, b) => b.spend - a.spend || b.impressions - a.impressions || a.channel.localeCompare(b.channel))
}

/** Ids and MBAs worth checking against the published snapshot. */
export function lookupCandidates(rows: readonly RawRow[]): { lineIds: string[]; mbas: string[]; legacyMbas: string[] } {
  const lineIds = new Set<string>()
  const mbas = new Set<string>()
  const legacyMbas = new Set<string>()
  for (const row of rows) {
    const nameId = lineIdInName(row.name) ?? lineIdInName(row.campaignName)
    for (const id of [...lineIdTokensInName(row.name), ...lineIdTokensInName(row.campaignName)]) lineIds.add(id)
    for (const t of [...mbaTokensInText(row.name), ...mbaTokensInText(row.campaignName)]) mbas.add(t)
    for (const id of [row.currentLineItemId, nameId]) {
      if (id && legacyLineIdReason(id)) legacyMbas.add(parseMatchLineId(id)!.mba)
    }
  }
  return {
    lineIds: [...lineIds].slice(0, MAX_LOOKUP_IDS),
    mbas: [...mbas].slice(0, MAX_LOOKUP_IDS),
    legacyMbas: [...legacyMbas].slice(0, MAX_LOOKUP_IDS),
  }
}

/** Binds in order: line ids, MBAs, legacy MBAs. Rows are KIND, VAL and (for `mline`) the snapshot SOURCE_TABLE in CH. */
export function buildPublishedLookupSql(lineIdCount: number, mbaCount: number, legacyMbaCount = 0): string | null {
  const parts: string[] = []
  if (lineIdCount > 0) {
    parts.push(`SELECT 'line' AS KIND, LOWER(TRIM(CAST(s.LINE_ITEM_ID AS VARCHAR))) AS VAL, CAST(NULL AS VARCHAR) AS CH
      FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT s
      WHERE LOWER(TRIM(CAST(s.LINE_ITEM_ID AS VARCHAR))) IN (${Array(lineIdCount).fill("?").join(", ")})`)
  }
  if (mbaCount > 0) {
    parts.push(`SELECT DISTINCT 'mba' AS KIND, LOWER(TRIM(CAST(s.MBA_NUMBER AS VARCHAR))) AS VAL, CAST(NULL AS VARCHAR) AS CH
      FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT s
      WHERE LOWER(TRIM(CAST(s.MBA_NUMBER AS VARCHAR))) IN (${Array(mbaCount).fill("?").join(", ")})`)
  }
  if (legacyMbaCount > 0) {
    parts.push(`SELECT 'mline' AS KIND, LOWER(TRIM(CAST(s.LINE_ITEM_ID AS VARCHAR))) AS VAL,
        LOWER(TRIM(CAST(s.SOURCE_TABLE AS VARCHAR))) AS CH
      FROM ASSEMBLEDVIEW.MART.XANO_LINE_ITEMS_SNAPSHOT s
      WHERE LOWER(TRIM(CAST(s.MBA_NUMBER AS VARCHAR))) IN (${Array(legacyMbaCount).fill("?").join(", ")})`)
  }
  return parts.length ? parts.join("\n      UNION ALL\n      ") : null
}

/** Read-only: the unmapped list with a suggestion per row, and per channel totals. */
export async function getUnmappedDelivery(
  query: UnmappedPlacementQueryFn,
  windowDays: number = UNMAPPED_DELIVERY_WINDOW_DAYS,
): Promise<{ windowDays: number; rows: UnmappedDeliveryRow[]; summary: UnmappedChannelSummary[] }> {
  const raw = (
    await query(buildUnmappedDeliverySql(), [windowDays, windowDays, windowDays], { label: "unmapped_delivery" })
  ).map(mapUnmappedDeliveryRow)

  const cand = lookupCandidates(raw)
  const lookupSql = buildPublishedLookupSql(cand.lineIds.length, cand.mbas.length, cand.legacyMbas.length)
  const lineIds = new Set<string>()
  const mbas = new Set<string>()
  const linesByMba = new Map<string, { lineItemId: string; lineChannel: string }[]>()
  if (lookupSql) {
    const found = await query(lookupSql, [...cand.lineIds, ...cand.mbas, ...cand.legacyMbas], {
      label: "unmapped_delivery_lookup",
    })
    for (const r of found) {
      const val = String(r.VAL ?? "").trim().toLowerCase()
      if (!val) continue
      if (r.KIND === "line") lineIds.add(val)
      else if (r.KIND === "mba") mbas.add(val)
      else if (r.KIND === "mline") {
        const mba = parseMatchLineId(val)?.mba
        if (!mba) continue
        // SOURCE_TABLE is media_plan_<line_channel> (CHANNEL_TO_SOURCE_TABLE).
        const lineChannel = String(r.CH ?? "").trim().toLowerCase().replace(/^media_plan_/, "")
        linesByMba.set(mba, [...(linesByMba.get(mba) ?? []), { lineItemId: val, lineChannel }])
      }
    }
  }
  const rows = raw.map((r) => ({ ...r, suggestion: suggestUnmappedFix(r, { lineIds, mbas, linesByMba }) }))
  return { windowDays, rows, summary: summariseUnmappedDelivery(rows) }
}

/** S5: days after which the queue drafts a note to the supplier. */
export const SUPPLIER_NOTE_AFTER_DAYS = 3

/** S5: whole days from the first unmatched delivery day to `todayISO` (Melbourne); 0 when the date is missing. */
export function daysUnmatched(row: Pick<UnmappedDeliveryRow, "firstDate">, todayISO: string): number {
  try {
    return Math.max(0, daysBetweenISO(row.firstDate, todayISO))
  } catch {
    return 0 // a blank or malformed warehouse date
  }
}

/** The id the platform name carries (or the warehouse took from it): coded name id first, then a plan-style current id. */
function platformLineId(row: Pick<UnmappedDeliveryRow, "name" | "campaignName" | "currentLineItemId">): string | null {
  const current = row.currentLineItemId && parseMatchLineId(row.currentLineItemId) ? row.currentLineItemId : null
  return lineIdInName(row.name) ?? lineIdInName(row.campaignName) ?? current
}

/**
 * S5: a supplier note is due when the supplier can fix the row (its platform
 * name carries no plan line id, or an old ML or no-code one) and it has been
 * unmatched for `SUPPLIER_NOTE_AFTER_DAYS`. A current-code id that does not
 * match is ours to fix (add the line, or relabel), never the supplier's. The
 * queue and the digest count both use this.
 */
export function supplierNoteDue(row: UnmappedDeliveryRow, todayISO: string): boolean {
  const id = platformLineId(row)
  if (id && !legacyLineIdReason(id)) return false
  return daysUnmatched(row, todayISO) >= SUPPLIER_NOTE_AFTER_DAYS
}

/**
 * S5: the note a planner copies to the supplier (or the trader, for a
 * self-serve platform) once `supplierNoteDue`. Null otherwise. Draft only:
 * the app sends nothing.
 */
export function supplierNoteDraft(row: UnmappedDeliveryRow, todayISO: string): string | null {
  if (!supplierNoteDue(row, todayISO)) return null
  const days = daysUnmatched(row, todayISO)
  const label = platformNameLabel(row.channel)
  const oldId = platformLineId(row)
  const target = row.suggestion.kind === "relabel" ? row.suggestion.lineItemId : null
  const ask = target
    ? `Please put ${target} in the ${label} name.`
    : row.suggestion.mba
      ? `Please put the ${oldId ? "current " : ""}plan line id (it starts ${row.suggestion.mba.toUpperCase()}) in the ${label} name.`
      : `Please tell us which booking this is, and put the plan line id in the ${label} name.`
  const problem = oldId
    ? `has carried the old plan line id ${oldId} for at least ${days} days`
    : `has had no Assembled Media plan line id for at least ${days} days`
  return [
    "Hi,",
    "",
    `Delivery on ${row.channel} ${problem}, so we cannot match it to the plan.`,
    "",
    `${label[0]!.toUpperCase()}${label.slice(1)}: ${row.name} (${row.platformEntityId})`,
    `Campaign: ${row.campaignName || "-"}${row.account ? ` (account ${row.account})` : ""}`,
    `Delivery: ${row.firstDate} to ${row.lastDate}, ${formatMoney(row.spend)} spend, ${row.impressions.toLocaleString("en-AU")} impressions`,
    "",
    ask,
    "",
    "Thanks",
  ].join("\n")
}

/** Rows for one client stem (BICAU, PGAAUS...): suggested MBA, name or campaign. Empty stem keeps all. */
export function filterUnmappedDeliveryByStem<T extends Pick<UnmappedDeliveryRow, "name" | "campaignName" | "suggestion">>(
  rows: readonly T[],
  stem: string,
): T[] {
  const s = stem.trim().toUpperCase()
  if (!s) return [...rows]
  return rows.filter(
    (row) =>
      (row.suggestion.mba ?? "").toUpperCase().startsWith(s) ||
      row.name.toUpperCase().includes(s) ||
      row.campaignName.toUpperCase().includes(s),
  )
}
