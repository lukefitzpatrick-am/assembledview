import "server-only";

import type { DateWindows } from "@/lib/pacing/campaigns/aggregate";
import type { KpiTargets } from "@/lib/pacing/campaigns/types";
import { fetchCampaignKpisForMbas } from "@/lib/xano/campaignKpi";
import {
  aggregateProgrammaticForLineItem,
  type ProgrammaticFactRow,
} from "@/lib/pacing/programmatic/aggregate";
import {
  resolveLiveProgrammaticPacingCampaignRows,
  type GetLiveProgrammaticLineItemsArgs,
  deriveProgrammaticPlatformLabel,
} from "@/lib/pacing/programmatic/resolveLiveProgrammaticLineItems";
import type {
  ProgrammaticPacingCampaignRow,
  ProgrammaticSnowflakeChannel,
} from "@/lib/pacing/programmatic/types";
import {
  computePacing,
  type PacingStatus,
} from "@/lib/pacing/maths";
import { pacingStatus } from "@/lib/pacing/status";
import { applyFixedCostProgrammaticDeliveryPresentation } from "@/lib/pacing/programmatic/fixedCostProgrammaticPresentation";
import { queryPacingFact } from "@/lib/snowflake/pacing-fact";
import { composerCountToISO } from "@/lib/pacing/countTo";
import { endedLineStatus } from "@/lib/pacing/endedCampaigns";
import { planCpvRateForLine } from "@/lib/pacing/kpi/planCpvRate";
import type { CampaignKpiRow } from "@/lib/xano/campaignKpi";
import { addDaysISO } from "@/lib/dates/civil"
import { recentDaily } from "@/lib/pacing/recentDaily"

export type FetchProgrammaticPacingCampaignRowsArgs = GetLiveProgrammaticLineItemsArgs & {
  /**
   * Last day counted (P1, `lib/pacing/countTo.ts`). Facts, line total and
   * status stop here. Liveness stays on `asOfDate`. Unset counts to `asOfDate`.
   */
  countToDate?: string;
};

function aggregateProgrammaticSpendWindows(
  rows: ProgrammaticFactRow[],
  windows: DateWindows
): { spendToDateLineTotal: number; spendToDateCurrentBurst: number; spendYesterday: number } {
  let spendToDateLineTotal = 0;
  let spendToDateCurrentBurst = 0;
  let spendYesterday = 0;

  for (const row of rows) {
    const d = row.DATE_DAY;
    const spent = row.AMOUNT_SPENT ?? 0;
    if (d >= windows.lineTotalStart && d <= windows.lineTotalEnd) {
      spendToDateLineTotal += spent;
    }
    if (
      windows.currentBurstStart &&
      windows.currentBurstEnd &&
      d >= windows.currentBurstStart &&
      d <= windows.currentBurstEnd
    ) {
      spendToDateCurrentBurst += spent;
    }
    if (d === windows.yesterday) {
      spendYesterday += spent;
    }
  }

  return { spendToDateLineTotal, spendToDateCurrentBurst, spendYesterday };
}

/** Maps maths PacingStatus → UI spend band (keeps over-pacing distinct from ahead). */
function lineItemStatusFromPacing(
  status: PacingStatus
): ProgrammaticPacingCampaignRow["lineItemStatus"] {
  return pacingStatus(status).status;
}

async function fetchFactsForChannel(
  snowflakeChannel: ProgrammaticSnowflakeChannel,
  lineItemIds: string[],
  startDate: string,
  endDate: string
): Promise<ProgrammaticFactRow[]> {
  if (lineItemIds.length === 0) return [];

  try {
    const rows = await queryPacingFact({
      channel: snowflakeChannel,
      lineItemIds,
      startDate,
      endDate,
    });
    return rows.map((row) => ({ ...row, snowflakeChannel }));
  } catch (err) {
    console.error(
      `[fetchProgrammaticPacingCampaignRows] Snowflake query failed for ${snowflakeChannel}`,
      { lineItemCount: lineItemIds.length, startDate, endDate, err }
    );
    // Dead warehouse ≠ “no campaigns” — propagate for ViewState / route 5xx.
    throw err;
  }
}

/**
 * Full programmatic pacing composer: resolves live prog* line items, hydrates
 * PACING_FACT actuals (display + video + OOH — Taboola rides display),
 * aggregates to line-item grain, and computes spend pacing.
 */
export async function fetchProgrammaticPacingCampaignRows(
  args: FetchProgrammaticPacingCampaignRowsArgs
): Promise<ProgrammaticPacingCampaignRow[]> {
  const rows = await resolveLiveProgrammaticPacingCampaignRows(args);
  if (rows.length === 0) return rows;

  const displayIds = Array.from(
    new Set(
      rows
        .filter((r) => r.snowflakeChannel === "programmatic-display")
        .map((r) => r.lineItemId.toLowerCase())
    )
  );
  const videoIds = Array.from(
    new Set(
      rows
        .filter((r) => r.snowflakeChannel === "programmatic-video")
        .map((r) => r.lineItemId.toLowerCase())
    )
  );

  const oohIds = Array.from(
    new Set(
      rows
        .filter((r) => r.snowflakeChannel === "programmatic-ooh")
        .map((r) => r.lineItemId.toLowerCase())
    )
  );

  const countTo = composerCountToISO(args);
  const lineTotalStart =
    rows
      .map((r) => r.lineItemStartDate)
      .filter((d): d is string => !!d)
      .sort()[0] ?? countTo;
  const yesterday = addDaysISO(args.asOfDate, -1);

  if (displayIds.length > 0 || videoIds.length > 0 || oohIds.length > 0) {
    const [displayFacts, videoFacts, oohFacts] = await Promise.all([
      fetchFactsForChannel("programmatic-display", displayIds, lineTotalStart, countTo),
      fetchFactsForChannel("programmatic-video", videoIds, lineTotalStart, countTo),
      fetchFactsForChannel("programmatic-ooh", oohIds, lineTotalStart, countTo),
    ]);
    const allFacts = [...displayFacts, ...videoFacts, ...oohFacts];

    const byLineItem = new Map<string, ProgrammaticFactRow[]>();
    for (const fact of allFacts) {
      const k = String(fact.LINE_ITEM_ID ?? "")
        .trim()
        .toLowerCase();
      if (!k) continue;
      let bucket = byLineItem.get(k);
      if (!bucket) {
        bucket = [];
        byLineItem.set(k, bucket);
      }
      bucket.push(fact);
    }

    for (const row of rows) {
      const matched = byLineItem.get(row.lineItemId.toLowerCase()) ?? [];
      const windows: DateWindows = {
        lineTotalStart: row.lineItemStartDate ?? lineTotalStart,
        lineTotalEnd: countTo,
        currentBurstStart: row.currentBurst?.startDate ?? null,
        currentBurstEnd: row.currentBurst?.endDate ?? null,
        yesterday,
      };

      const { metrics, deliverableActual, campaigns } = aggregateProgrammaticForLineItem(
        matched,
        windows,
        row.deliverableMetric
      );
      const spendWindows = aggregateProgrammaticSpendWindows(matched, windows);

      row.spendToDateLineTotal = spendWindows.spendToDateLineTotal;
      row.spendToDateCurrentBurst = spendWindows.spendToDateCurrentBurst;
      row.spendYesterday = spendWindows.spendYesterday;

      row.spend = metrics.spend;
      row.impressions = metrics.impressions;
      row.clicks = metrics.clicks;
      row.results = metrics.results;
      row.videoViews = metrics.videoViews;
      row.deliverableActual = deliverableActual;
      row.ctr = metrics.ctr;
      row.conversionRate = metrics.conversionRate;
      row.cpm = metrics.cpm;
      row.cpv = metrics.cpv;
      row.vtr = metrics.vtr;
      row.platformCampaigns = campaigns;
      row.recentDaily = recentDaily(matched, countTo, (fact) => fact.AMOUNT_SPENT, windows.lineTotalStart);

      // Refine platform label from Snowflake campaign/entity names when plan platform is thin.
      if (matched.length > 0) {
        const sample = matched[0]!;
        row.platformLabel = deriveProgrammaticPlatformLabel({
          platform: row.platform,
          campaignName: sample.CAMPAIGN_NAME,
          entityName: sample.ENTITY_NAME,
          lineItemName: row.creativeTargeting,
        });
      }

      row.spendRemainingCurrentBurst =
        row.currentBurst !== null
          ? row.currentBurst.budget - spendWindows.spendToDateCurrentBurst
          : null;
      row.spendRemainingLineTotal = row.totalLineItemBudget - spendWindows.spendToDateLineTotal;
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
          spendToDate: spendWindows.spendToDateCurrentBurst,
          spendYesterday: spendWindows.spendYesterday,
          impressionsToDate: metrics.impressions,
          clicksToDate: metrics.clicks,
          conversionsToDate: 0,
          revenueToDate: 0,
          asOfDate: countTo,
        });
        row.lineItemStatus = lineItemStatusFromPacing(mathsOutput.status);
      }
    }
  }

  const mbaVersionPairs = rows.map((r) => ({
    mbaNumber: r.mbaNumber,
    versionNumber: r.mediaPlanVersionNumber,
  }));
  const campaignKpiRows = await fetchCampaignKpisForMbas({ mbaVersionPairs });

  const kpiTargetsByKey = new Map<string, KpiTargets>();
  const kpiRowsByKey = new Map<string, CampaignKpiRow>();

  function makeKpiKey(mba: string, version: number, lineItemId: string): string {
    return `${mba}|${version}|${lineItemId.toLowerCase().trim()}`;
  }

  for (const ck of campaignKpiRows) {
    const key = makeKpiKey(ck.mba_number, ck.version_number, ck.line_item_id);
    if (kpiTargetsByKey.has(key)) {
      console.warn(`[fetchProgrammaticPacingCampaignRows] duplicate campaign_kpi for ${key}`);
    }
    kpiRowsByKey.set(key, ck);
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
    // C2: CPV is the plan rate; saved campaign_kpi.cpv is ignored.
    row.planCpvRate = planCpvRateForLine({
      lineItemId: row.lineItemId,
      planLine: row.kpiPlanLine,
      kpiRow: kpiRowsByKey.get(key) ?? null,
    });
    applyFixedCostProgrammaticDeliveryPresentation(row);
  }

  return rows;
}
