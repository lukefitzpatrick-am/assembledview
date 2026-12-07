import "server-only";

import { campaignEndedBefore } from "@/lib/pacing/endedCampaigns";
import { withoutFactSkippedLines } from "@/lib/delivery/trackingType";
import { findCurrentBurstIndex } from "@/lib/pacing/burst/currentBurst";
import { parseBurstsToNormalised } from "@/lib/pacing/burst/parseBursts";
import { type VersionRow } from "@/lib/pacing/campaigns/fetchSearchPacingCampaignRows";
import {
  resolveLivePlanLineItems,
} from "@/lib/pacing/plans/resolveLivePlanLineItems";
import type {
  AdServingChannelFamily,
  AdServingPacingCampaignRow,
} from "@/lib/pacing/ad-serving/types";
import { type MediaPlanMaster } from "@/lib/types/mediaPlanMaster";
import {
  packageHasNoUnitTarget,
  type PackageUnitTargetOptions,
} from "@/lib/delivery/packageUnitTarget";
import { adServingPartnerPublisher } from "@/lib/pacing/ad-serving/composeAdServingPacingRows";

export type GetLiveAdServingLineItemsArgs = {
  asOfDate: string;
  allowedClientSlugs: Set<string> | null;
  mbaNumber?: string;
  /**
   * P14: package lines have no unit target (`expert_package_quantity`).
   * Unset reads the switch.
   */
  packageNoUnitTarget?: boolean;
  /** S7 part 2: `pacing_reads_tracking_type`. Unset reads the switch. */
  pacingReadsTrackingType?: boolean;
};

export type LiveAdServingLineItemInput = {
  master: MediaPlanMaster;
  versionRow: VersionRow;
  digitalRow: Record<string, unknown>;
  channelFamily: AdServingChannelFamily;
};

type DigitalTableSpec = {
  tableName: string;
  channelFamily: AdServingChannelFamily;
};

/** CM360-scope digital channels — same set as dashboard Ad Serving block. */
const DIGITAL_TABLES: DigitalTableSpec[] = [
  { tableName: "media_plan_digi_display", channelFamily: "digitalDisplay" },
  { tableName: "media_plan_digi_video", channelFamily: "digitalVideo" },
  { tableName: "media_plan_digi_audio", channelFamily: "digitalAudio" },
  { tableName: "media_plan_digi_bvod", channelFamily: "bvod" },
];

/**
 * Plan deliverable totals by buy type — mirrors directDigitalAdapterShared.bookedDeliverables,
 * except a CPV line books views (C-187 (1), Luke 7 Dec 2026), not impressions.
 * P14: a package line has none when `packageNoUnitTarget` is on.
 */
export function bookedDeliverablesFromRow(
  row: Record<string, unknown>,
  options?: PackageUnitTargetOptions
): {
  impressions: number;
  clicks: number;
  views: number;
} {
  const buy = String(row.buy_type ?? row.buyType ?? "")
    .trim()
    .toLowerCase();
  if (packageHasNoUnitTarget(buy, options)) return { impressions: 0, clicks: 0, views: 0 };
  const bursts = parseBurstsToNormalised(row.bursts_json ?? row.bursts);
  const total = bursts.reduce((sum, b) => sum + (b.calculatedValue > 0 ? b.calculatedValue : 0), 0);
  if (buy === "cpc" || buy === "cpa" || buy === "cpl") {
    return { impressions: 0, clicks: total, views: 0 };
  }
  if (buy === "cpv") return { impressions: 0, clicks: 0, views: total };
  return { impressions: total, clicks: 0, views: 0 };
}

export async function resolveLiveAdServingLineItemInputs(
  args: GetLiveAdServingLineItemsArgs
): Promise<LiveAdServingLineItemInput[]> {
  const specByEndpoint = new Map(DIGITAL_TABLES.map((spec) => [spec.tableName, spec]));
  const rows = await resolveLivePlanLineItems({
    endpoints: DIGITAL_TABLES.map((spec) => spec.tableName),
    asOfDate: args.asOfDate,
    allowedClientSlugs: args.allowedClientSlugs,
    mbaNumber: args.mbaNumber,
    channelLabel: "ad-serving",
  });

  const inputs: LiveAdServingLineItemInput[] = [];
  for (const row of rows) {
    const spec = specByEndpoint.get(row.endpoint);
    if (!spec) continue;
    inputs.push({
      master: row.master,
      versionRow: row.versionRow,
      digitalRow: row.lineItem,
      channelFamily: spec.channelFamily,
    });
  }
  return inputs;
}

function mapDigitalRowToCampaignRow(
  master: MediaPlanMaster,
  versionRow: VersionRow,
  dr: Record<string, unknown>,
  asOfDate: string,
  channelFamily: AdServingChannelFamily,
  options?: PackageUnitTargetOptions
): AdServingPacingCampaignRow {
  const bursts = parseBurstsToNormalised(dr.bursts_json ?? dr.bursts);
  const lineItemStartDate = bursts.length > 0 ? bursts[0]!.startDate : null;
  const lineItemEndDate = bursts.length > 0 ? bursts[bursts.length - 1]!.endDate : null;
  const currentBurstIndex = findCurrentBurstIndex(bursts, asOfDate);
  const currentBurst = currentBurstIndex !== null ? bursts[currentBurstIndex]! : null;
  const booked = bookedDeliverablesFromRow(dr, options);
  const noUnitTarget = packageHasNoUnitTarget(dr.buy_type ?? dr.buyType, options);
  // B32: a Channel Factory Digital Video line carries its publisher, so the
  // composer reads its partner-file rows and the portfolio finds its source.
  const partnerPublisher = adServingPartnerPublisher(channelFamily, dr.publisher, dr.platform);

  const deliverableKind: AdServingPacingCampaignRow["deliverableKind"] =
    booked.impressions > 0
      ? "impressions"
      : booked.clicks > 0
        ? "clicks"
        : booked.views > 0
          ? "views"
          : null;
  const deliverableTarget =
    deliverableKind === "impressions"
      ? booked.impressions
      : deliverableKind === "clicks"
        ? booked.clicks
        : deliverableKind === "views"
          ? booked.views
          : 0;

  return {
    mbaNumber: master.mba_number,
    mediaPlanVersionId: versionRow.id,
    mediaPlanVersionNumber: master.version_number,
    lineItemId: String(dr.line_item_id ?? dr.lineItemId ?? "")
      .trim()
      .toLowerCase(),
    lineItemNumber: Number(dr.line_item ?? dr.lineItem ?? 0) || 0,
    xanoRowId: Number(dr.id) || 0,

    clientName: master.mp_client_name,
    campaignName: master.mp_campaignname,
    campaignStatus: master.campaign_status.trim().toLowerCase(),
    campaignStartDate: master.campaign_start_date,
    campaignEndDate: master.campaign_end_date,
    campaignEnded: campaignEndedBefore(master.campaign_end_date, asOfDate),
    brand: versionRow.brand ?? null,
    platform: String(dr.platform ?? "").trim(),
    bidStrategy: String(dr.bid_strategy ?? dr.bidStrategy ?? "").trim(),
    buyType: String(dr.buy_type ?? dr.buyType ?? "").trim(),
    creativeTargeting: String(dr.creative_targeting ?? dr.creativeTargeting ?? "").trim(),
    creative: String(dr.creative ?? "").trim(),
    buyingDemo: String(dr.buying_demo ?? dr.buyingDemo ?? "").trim(),
    market: String(dr.market ?? "").trim(),

    channelFamily,

    lineItemStartDate,
    lineItemEndDate,
    totalBursts: bursts.length,
    bursts,
    currentBurstIndex,
    currentBurst,

    lineItemStatus: "no-data",

    plannedImpressions: booked.impressions,
    plannedClicks: booked.clicks,
    plannedViews: booked.views,

    impressions: 0,
    clicks: 0,
    ctr: null,
    videoCompletes: 0,
    results: 0,
    daysActive: 0,

    deliverableProgress: null,
    deliverableActual: 0,
    deliverableTarget,
    deliverableKind,
    budgetIncludesFees: dr.budget_includes_fees === true,
    ...(noUnitTarget ? { noUnitTarget: true } : {}),
    ...(partnerPublisher !== undefined ? { publisher: partnerPublisher } : {}),
  };
}

export async function resolveLiveAdServingPacingCampaignRows(
  args: GetLiveAdServingLineItemsArgs
): Promise<AdServingPacingCampaignRow[]> {
  const resolved = await resolveLiveAdServingLineItemInputs(args);
  const flags =
    args.packageNoUnitTarget === undefined || args.pacingReadsTrackingType === undefined
      ? await (await import("@/lib/delivery/deliveryFlags.server")).readDeliveryFlags()
      : null;
  const packageNoUnitTarget = args.packageNoUnitTarget ?? flags?.packageNoUnitTarget ?? false;
  const inputs = withoutFactSkippedLines(
    resolved,
    (input) => input.digitalRow,
    args.pacingReadsTrackingType ?? flags?.pacingReadsTrackingType ?? false,
  );
  return inputs.map(({ master, versionRow, digitalRow, channelFamily }) =>
    mapDigitalRowToCampaignRow(master, versionRow, digitalRow, args.asOfDate, channelFamily, {
      packageNoUnitTarget,
    })
  );
}
