import "server-only";

import { readPacingMasters, readPacingVersions } from "@/lib/data/readPacing";
import { withoutFactSkippedLines } from "@/lib/delivery/trackingType";
import { publishedVersionFromMaster } from "@/lib/mediaplan/publishedVersionGuard";
import { aggregateForLineItem } from "@/lib/pacing/campaigns/aggregate";
import { findCurrentBurstIndex, inclusiveDaysBetween } from "@/lib/pacing/burst/currentBurst";
import { parseBurstsToNormalised } from "@/lib/pacing/burst/parseBursts";
import type { KpiTargets, SearchPacingCampaignRow } from "@/lib/pacing/campaigns/types";
import { fetchCampaignKpisForMbas } from "@/lib/xano/campaignKpi";
import {
  computePacing,
  type PacingStatus,
} from "@/lib/pacing/maths";
import { pacingStatus } from "@/lib/pacing/status";
import { slugifyPlanClientName } from "@/lib/pacing/scope/resolveClientSlugs";
import { getSearchCampaignsPacingData } from "@/lib/snowflake/search-campaigns-pacing";
import { type MediaPlanMaster } from "@/lib/types/mediaPlanMaster";
import { campaignEndedBefore, endedLineStatus, isListedOnAdminPacing } from "@/lib/pacing/endedCampaigns";
import { boundedMap } from "@/lib/utils/boundedMap";
import { composerCountToISO } from "@/lib/pacing/countTo";
import { addDaysISO } from "@/lib/dates/civil"
import { recentDaily } from "@/lib/pacing/recentDaily"

/** Parallel per-master fetches; well under Launch-plan 100 req/s ceiling. */
const XANO_MASTER_FETCH_CONCURRENCY = 8;

export type FetchSearchPacingCampaignRowsArgs = {
  asOfDate: string;
  allowedClientSlugs: Set<string> | null;
  /** When set, only this MBA is resolved — per-MBA work, not the book. */
  mbaNumber?: string;
  /**
   * Last day counted (P1, `lib/pacing/countTo.ts`). Facts, line total and
   * status stop here. Liveness stays on `asOfDate`. Unset counts to `asOfDate`.
   */
  countToDate?: string;
  /** S7 part 2: `pacing_reads_tracking_type`. Unset reads the switch. */
  pacingReadsTrackingType?: boolean;
};

export type GetLiveSearchLineItemsArgs = FetchSearchPacingCampaignRowsArgs;

export type LiveSearchLineItemInput = {
  master: MediaPlanMaster;
  versionRow: VersionRow;
  searchRow: Record<string, unknown>;
};

/**
 * Resolves live search line items (masters, versions, channel rows)
 * without Snowflake hydration. Postgres `line_items` only.
 */
export async function resolveLiveSearchLineItemInputs(
  args: GetLiveSearchLineItemsArgs
): Promise<LiveSearchLineItemInput[]> {
  return resolveSearchLineItemsFromPostgres(args);
}

async function resolveSearchLineItemsFromPostgres(
  args: GetLiveSearchLineItemsArgs
): Promise<LiveSearchLineItemInput[]> {
  const { readPlanMasters, readPlanVersionsForMbas, fetchLineItemsFromPostgresByEndpoint } =
    await import("@/lib/data/readMediaPlans");

  const masters = (await readPlanMasters({ readLimits: true }))
    .map((r) => toMaster(r as Record<string, unknown>))
    .filter((m): m is MediaPlanMaster => m !== null);
  const wantMba = args.mbaNumber?.trim().toLowerCase() || "";
  const liveMasters = masters.filter((m) => {
    if (wantMba && norm(m.mba_number) !== wantMba) return false;
    // Live on the view day, or ended within ENDED_CAMPAIGN_LISTED_DAYS (23 Oct).
    if (!isListedOnAdminPacing(m.campaign_status, m.campaign_start_date, m.campaign_end_date, args.asOfDate)) return false;
    if (!m.campaign_start_date || !m.campaign_end_date) return false;
    if (args.asOfDate < m.campaign_start_date) return false;
    if (args.allowedClientSlugs !== null) {
      const slug = slugifyPlanClientName(m.mp_client_name);
      if (!slug || !args.allowedClientSlugs.has(slug)) return false;
    }
    return true;
  });
  if (liveMasters.length === 0) return [];

  const versions = await readPlanVersionsForMbas(
    liveMasters.map((m) => m.mba_number),
    { readLimits: true },
  );
  const versionRowsByMba = new Map<string, VersionRow>();
  const liveMbaSet = new Set(liveMasters.map((m) => norm(m.mba_number)));
  const wantVersion = new Map(
    liveMasters.map((m) => [norm(m.mba_number), publishedVersionFromMaster(m)] as const)
  );
  for (const raw of versions) {
    const row = raw as Record<string, unknown>;
    const mba = norm(row.mba_number);
    if (!mba || !liveMbaSet.has(mba)) continue;
    const versionNumber = parseVersion(row.version_number);
    if (versionNumber !== wantVersion.get(mba)) continue;
    const id = Number(row.id);
    if (!Number.isFinite(id)) continue;
    const brand =
      row.brand !== undefined && row.brand !== null ? String(row.brand).trim() || null : null;
    versionRowsByMba.set(mba, { id, version_number: versionNumber, brand });
  }

  const perMaster = await boundedMap(
    liveMasters,
    async (master) => {
      const published = publishedVersionFromMaster(master);
      const versionRow = versionRowsByMba.get(norm(master.mba_number));
      if (!versionRow || published <= 0) {
        console.warn(
          "[pacing/campaigns] no published version row for master",
          master.mba_number,
          master.version_number
        );
        return [] as LiveSearchLineItemInput[];
      }

      const searchRows = await fetchLineItemsFromPostgresByEndpoint(
        "media_plan_search",
        master.mba_number,
        published,
        { readLimits: true },
      );
      const inputs: LiveSearchLineItemInput[] = [];
      for (const searchRow of searchRows) {
        const lineItemId = String(searchRow.line_item_id ?? searchRow.lineItemId ?? "").trim();
        if (!lineItemId) {
          console.warn(
            "[pacing/campaigns] search row missing line_item_id",
            master.mba_number,
            searchRow.id
          );
          continue;
        }
        inputs.push({ master, versionRow, searchRow });
      }
      return inputs;
    },
    XANO_MASTER_FETCH_CONCURRENCY
  );

  const out = perMaster.flat();
  if (out.length === 0) {
    console.warn("[pacing/plans] no line items for live masters", {
      channel: "search",
      backend: "postgres",
      liveMasterCount: liveMasters.length,
      endpoints: ["media_plan_search"],
    });
  }
  return out;
}

export type VersionRow = {
  id: number;
  version_number: number;
  brand?: string | null;
};

function parseVersion(value: unknown): number {
  const n = typeof value === "string" ? Number.parseInt(value, 10) : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function norm(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function toMaster(row: Record<string, unknown>): MediaPlanMaster | null {
  const mba = String(row.mba_number ?? "").trim();
  if (!mba) return null;
  const id = Number(row.id);
  if (!Number.isFinite(id)) return null;
  return {
    id,
    mba_number: mba,
    mp_client_name: String(row.mp_client_name ?? "").trim(),
    mp_campaignname: String(row.mp_campaignname ?? row.campaign_name ?? "").trim(),
    version_number: parseVersion(row.version_number),
    campaign_status: String(row.campaign_status ?? ""),
    campaign_start_date: String(row.campaign_start_date ?? "").trim().slice(0, 10),
    campaign_end_date: String(row.campaign_end_date ?? "").trim().slice(0, 10),
    mp_campaignbudget: Number(row.mp_campaignbudget ?? row.campaign_budget ?? 0) || 0,
    created_at: typeof row.created_at === "number" ? row.created_at : undefined,
  };
}

export async function fetchAllMasters(): Promise<MediaPlanMaster[]> {
  // Postgres masters crawl for all pacing composers.
  const raw = await readPacingMasters();
  return (raw ?? [])
    .map((r) => toMaster(r as Record<string, unknown>))
    .filter((m): m is MediaPlanMaster => m !== null);
}

export async function fetchCurrentVersionRowsForMasters(
  masters: MediaPlanMaster[]
): Promise<Map<string, VersionRow>> {
  // Postgres versions crawl, scoped to these MBAs. Search lines come from published `line_items`.
  const wantMba = new Set(masters.map((m) => norm(m.mba_number)));
  const allVersions = await readPacingVersions(wantMba);

  const wantVersion = new Map(
    masters.map((m) => [norm(m.mba_number), m.version_number] as const)
  );

  const map = new Map<string, VersionRow>();
  for (const raw of allVersions ?? []) {
    const row = raw as Record<string, unknown>;
    const mba = norm(row.mba_number);
    if (!mba || !wantMba.has(mba)) continue;
    const versionNumber = parseVersion(row.version_number);
    if (versionNumber !== wantVersion.get(mba)) continue;
    const id = Number(row.id);
    if (!Number.isFinite(id)) continue;
    const brand =
      row.brand !== undefined && row.brand !== null ? String(row.brand).trim() || null : null;
    map.set(mba, { id, version_number: versionNumber, brand });
  }
  return map;
}

function mapSearchRowToCampaignRow(
  master: MediaPlanMaster,
  versionRow: VersionRow,
  sr: Record<string, unknown>,
  asOfDate: string
): SearchPacingCampaignRow {
  const bursts = parseBurstsToNormalised(sr.bursts_json ?? sr.bursts);
  const lineItemStartDate = bursts.length > 0 ? bursts[0]!.startDate : null;
  const lineItemEndDate = bursts.length > 0 ? bursts[bursts.length - 1]!.endDate : null;
  const totalLineItemBudget = bursts.reduce((acc, b) => acc + b.budget, 0);
  const currentBurstIndex = findCurrentBurstIndex(bursts, asOfDate);
  const currentBurst = currentBurstIndex !== null ? bursts[currentBurstIndex]! : null;
  const burstDays = currentBurst
    ? inclusiveDaysBetween(currentBurst.startDate, currentBurst.endDate)
    : null;
  const burstDaysRemaining = currentBurst
    ? inclusiveDaysBetween(asOfDate, currentBurst.endDate)
    : null;
  const spendRemainingCurrentBurst = currentBurst ? currentBurst.budget : null;
  const spendRemainingLineTotal = totalLineItemBudget;
  const spendPerDayRemaining =
    spendRemainingCurrentBurst !== null && burstDaysRemaining && burstDaysRemaining > 0
      ? spendRemainingCurrentBurst / burstDaysRemaining
      : null;

  return {
    mbaNumber: master.mba_number,
    mediaPlanVersionId: versionRow.id,
    mediaPlanVersionNumber: master.version_number,
    lineItemId: String(sr.line_item_id ?? sr.lineItemId ?? "").trim().toLowerCase(),
    lineItemNumber: Number(sr.line_item ?? sr.lineItem ?? 0) || 0,
    xanoRowId: Number(sr.id) || 0,

    clientName: master.mp_client_name,
    campaignName: master.mp_campaignname,
    campaignStatus: master.campaign_status.trim().toLowerCase(),
    campaignStartDate: master.campaign_start_date,
    campaignEndDate: master.campaign_end_date,
    campaignEnded: campaignEndedBefore(master.campaign_end_date, asOfDate),
    brand: versionRow.brand ?? null,
    platform: String(sr.platform ?? "").trim(),
    bidStrategy: String(sr.bid_strategy ?? sr.bidStrategy ?? "").trim(),
    buyType: String(sr.buy_type ?? sr.buyType ?? "").trim(),
    creativeTargeting: String(sr.creative_targeting ?? sr.creativeTargeting ?? "").trim(),
    creative: String(sr.creative ?? "").trim(),
    buyingDemo: String(sr.buying_demo ?? sr.buyingDemo ?? "").trim(),
    market: String(sr.market ?? "").trim(),
    fixedCostMedia: !!sr.fixed_cost_media,
    clientPaysForMedia: !!sr.client_pays_for_media,
    budgetIncludesFees: !!sr.budget_includes_fees,

    lineItemStartDate,
    lineItemEndDate,
    totalLineItemBudget,
    totalBursts: bursts.length,
    bursts,
    currentBurstIndex,
    currentBurst,

    lineItemStatus: "no-data",
    burstDays,
    burstDaysRemaining,
    spendPerDayRemaining,
    spendRemainingCurrentBurst,
    spendRemainingLineTotal,

    platformCampaigns: [],
    spendToDateCurrentBurst: 0,
    spendToDateLineTotal: 0,
    spendYesterday: 0,
    impressions: 0,
    clicks: 0,
    conversions: 0,
    revenue: 0,
    cpc: null,
    ctr: null,
    cpm: null,

    kpiTargets: null,
  };
}

export async function fetchSearchPacingCampaignRows(
  args: FetchSearchPacingCampaignRowsArgs
): Promise<SearchPacingCampaignRow[]> {
  // S7 part 2: here, not in the resolver, so orphan detection still sees the line.
  const inputs = withoutFactSkippedLines(
    await resolveLiveSearchLineItemInputs(args),
    (input) => input.searchRow,
    args.pacingReadsTrackingType ??
      (await (await import("@/lib/delivery/deliveryFlags.server")).readDeliveryFlags()).pacingReadsTrackingType,
  );
  const rows: SearchPacingCampaignRow[] = inputs.map(({ master, versionRow, searchRow }) =>
    mapSearchRowToCampaignRow(master, versionRow, searchRow, args.asOfDate)
  );

  if (rows.length === 0) return rows;

  // --- KPI targets (Feature 2a) ---
  const mbaVersionPairs = rows.map((r) => ({
    mbaNumber: r.mbaNumber,
    versionNumber: r.mediaPlanVersionNumber,
  }));
  const campaignKpiRows = await fetchCampaignKpisForMbas({ mbaVersionPairs });

  const kpiTargetsByKey = new Map<string, KpiTargets>();

  function makeKpiKey(mba: string, version: number, lineItemId: string): string {
    return `${mba}|${version}|${lineItemId.toLowerCase().trim()}`;
  }

  for (const ck of campaignKpiRows) {
    const key = makeKpiKey(ck.mba_number, ck.version_number, ck.line_item_id);
    if (kpiTargetsByKey.has(key)) {
      console.warn(`[fetchSearchPacingCampaignRows] duplicate campaign_kpi for ${key}`);
    }
    kpiTargetsByKey.set(key, {
      mediaType: ck.media_type ?? null,
      publisher: ck.publisher ?? null,
      bidStrategy: ck.bid_strategy ?? null,
      ctr: ck.ctr,
      // CPV target is the plan CPV (23 Oct); saved campaign_kpi.cpv is never read.
      cpv: null,
      conversionRate: ck.conversion_rate,
      vtr: ck.vtr,
      frequency: ck.frequency,
    });
  }

  for (const row of rows) {
    const key = makeKpiKey(row.mbaNumber, row.mediaPlanVersionNumber, row.lineItemId);
    row.kpiTargets = kpiTargetsByKey.get(key) ?? null;
  }

  // --- Snowflake hydration (Part 2) ---
  const countTo = composerCountToISO(args);
  const lineItemIds = Array.from(new Set(rows.map((r) => r.lineItemId.toLowerCase())));
  const lineTotalStart =
    rows
      .map((r) => r.lineItemStartDate)
      .filter((d): d is string => !!d)
      .sort()[0] ?? countTo;
  const yesterday = addDaysISO(args.asOfDate, -1);

  const snowflakeRows = await getSearchCampaignsPacingData({
    lineItemIds,
    startDate: lineTotalStart,
    endDate: countTo,
  });

  const byLineItem = new Map<string, typeof snowflakeRows>();
  for (const sr of snowflakeRows) {
    const k = sr.LINE_ITEM_ID;
    let bucket = byLineItem.get(k);
    if (!bucket) {
      bucket = [];
      byLineItem.set(k, bucket);
    }
    bucket.push(sr);
  }

  for (const row of rows) {
    const k = row.lineItemId.toLowerCase();
    const matched = byLineItem.get(k) ?? [];
    const { lineItemKpis, platformCampaigns } = aggregateForLineItem(matched, {
      lineTotalStart: row.lineItemStartDate ?? lineTotalStart,
      lineTotalEnd: countTo,
      currentBurstStart: row.currentBurst?.startDate ?? null,
      currentBurstEnd: row.currentBurst?.endDate ?? null,
      yesterday,
    });

    Object.assign(row, lineItemKpis);
    row.platformCampaigns = platformCampaigns;
    row.recentDaily = recentDaily(matched, countTo, (fact) => fact.AMOUNT_SPENT, row.lineItemStartDate ?? lineTotalStart);

    row.spendRemainingCurrentBurst =
      row.currentBurst !== null
        ? row.currentBurst.budget - lineItemKpis.spendToDateCurrentBurst
        : null;
    row.spendRemainingLineTotal = row.totalLineItemBudget - lineItemKpis.spendToDateLineTotal;
    row.spendPerDayRemaining =
      row.spendRemainingCurrentBurst !== null &&
      row.burstDaysRemaining !== null &&
      row.burstDaysRemaining > 0
        ? row.spendRemainingCurrentBurst / row.burstDaysRemaining
        : null;

    if (row.campaignEnded) {
      // Ended campaign: full-flight spend ÷ line budget.
      row.lineItemStatus = endedLineStatus(row.spendToDateLineTotal, row.totalLineItemBudget);
    } else if (row.currentBurst === null) {
      row.lineItemStatus = "no-data";
    } else {
      const mathsOutput = computePacing({
        lineItemBudget: row.currentBurst.budget,
        startDate: row.currentBurst.startDate,
        endDate: row.currentBurst.endDate,
        spendToDate: lineItemKpis.spendToDateCurrentBurst,
        spendYesterday: lineItemKpis.spendYesterday,
        impressionsToDate: lineItemKpis.impressions,
        clicksToDate: lineItemKpis.clicks,
        conversionsToDate: lineItemKpis.conversions,
        revenueToDate: lineItemKpis.revenue,
        asOfDate: countTo,
      });
      row.lineItemStatus = lineItemStatusFromPacing(mathsOutput.status);
    }
  }

  return rows;
}

/** Maps maths PacingStatus → UI spend band (keeps over-pacing distinct from ahead). */
function lineItemStatusFromPacing(
  status: PacingStatus
): SearchPacingCampaignRow["lineItemStatus"] {
  return pacingStatus(status).status;
}
