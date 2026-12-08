/**
 * Social pacing row types (S1).
 *
 * SocialPacingCampaignRow is the social analogue of SearchPacingCampaignRow.
 * Social uses RESULTS / VIDEO_3S_VIEWS in place of Search's CONVERSIONS / REVENUE.
 * deliverableMetric comes from mapDeliverableMetric; deliverableTarget is the sum
 * of burst calculatedValue for the line item.
 */

import type { KpiReviewPlanLine } from "@/lib/kpi/kpiReview";
import type { KpiTargets, NormalisedBurst } from "@/lib/pacing/campaigns/types";
import type { DeliverableMetric } from "@/lib/pacing/deliverables/mapDeliverableMetric";

export type SocialPlatform = "meta" | "tiktok" | "reddit" | "pinterest";

/**
 * Snowflake delivery metrics and KPI ratios reused at line-item, platform-campaign,
 * and ad-set levels (mirrors SearchPacingKpis carrying cpc/ctr/cpm on breakdowns).
 *
 * Frequency is intentionally absent from actuals: the social fact has no reach
 * column, so frequency can never get an actual.
 */
export type SocialPacingMetrics = {
  spend: number;
  impressions: number;
  clicks: number;
  results: number;
  videoViews: number;
  ctr: number | null; // SUM(clicks) / SUM(impressions) — decimal ratio; null if impressions = 0
  conversionRate: number | null; // SUM(results) / SUM(clicks) — decimal ratio; null if clicks = 0
  cpv: number | null; // SUM(spend) / SUM(videoViews) — dollars; null if videoViews = 0
  vtr: number | null; // SUM(videoViews) / SUM(impressions) — decimal ratio; null if impressions = 0
};

/** One ad set under a platform campaign. */
export type SocialAdSetBreakdown = SocialPacingMetrics & {
  entityId: string;
  entityName: string;
};

/** One platform campaign under a Xano line item, containing its ad sets. */
export type SocialPlatformCampaignBreakdown = SocialPacingMetrics & {
  campaignId: string;
  campaignName: string;
  adSets: SocialAdSetBreakdown[];
};

export type SocialPacingCampaignRow = {
  // --- Identity ---
  mbaNumber: string;
  mediaPlanVersionId: number; // media_plan_social.media_plan_version (Xano version row id)
  mediaPlanVersionNumber: number; // master.version_number
  lineItemId: string; // e.g. "candel001SO1"
  lineItemNumber: number; // media_plan_social.line_item
  xanoRowId: number; // media_plan_social.id

  // --- Xano scalars (social row + master) ---
  clientName: string; // master.mp_client_name
  campaignName: string; // master.mp_campaignname
  campaignStatus: string; // master.campaign_status (lowercased)
  campaignStartDate: string; // master.campaign_start_date
  campaignEndDate: string; // master.campaign_end_date
  /**
   * Campaign ended before the view day; listed for ENDED_CAMPAIGN_LISTED_DAYS
   * after its end date (`lib/pacing/endedCampaigns.ts`). Status is line spend
   * ÷ line budget over the full flight.
   */
  campaignEnded?: boolean;
  brand: string | null; // versions.brand (if hydrated; may be null)
  platform: string;
  bidStrategy: string;
  buyType: string;
  creativeTargeting: string; // mapped to spreadsheet "Line Item Targeting"
  creative: string;
  buyingDemo: string;
  market: string;
  fixedCostMedia: boolean;
  /** B23 FC11: fixed cost from this Melbourne day. Only when the switch is on and a date is saved. */
  fixedCostFrom?: string;
  clientPaysForMedia: boolean;
  budgetIncludesFees: boolean;

  // --- Social-specific ---
  socialPlatform: SocialPlatform;
  deliverableMetric: DeliverableMetric;
  deliverableTarget: number; // sum(burst.calculatedValue)

  // --- Derived from bursts_json ---
  lineItemStartDate: string | null; // YYYY-MM-DD, min(burst.startDate)
  lineItemEndDate: string | null; // YYYY-MM-DD, max(burst.endDate)
  totalLineItemBudget: number; // sum(burst.budget)
  totalBursts: number;
  bursts: NormalisedBurst[];
  currentBurstIndex: number | null; // null if today is outside all bursts
  currentBurst: NormalisedBurst | null;

  // --- Calculated pacing (Part 2: real values) ---
  lineItemStatus: "on-track" | "ahead" | "behind" | "over-pacing" | "no-data";
  burstDays: number | null;
  burstDaysRemaining: number | null;
  spendPerDayRemaining: number | null;
  spendRemainingCurrentBurst: number | null; // burstBudget - spendToDateCurrentBurst
  spendRemainingLineTotal: number | null; // totalLineItemBudget - spendToDateLineTotal

  // --- Snowflake spend pacing ---
  spendToDateLineTotal: number;
  spendToDateCurrentBurst: number;
  spendYesterday: number;

  // --- Snowflake actuals (line-item aggregated) ---
  spend: number;
  impressions: number;
  clicks: number;
  results: number;
  videoViews: number;
  deliverableActual: number; // value of whichever deliverableMetric applies
  /** Line-item KPI actuals — copied from aggregateSocialForLineItem metrics (single source of truth). */
  ctr: number | null;
  conversionRate: number | null;
  cpv: number | null;
  vtr: number | null;

  /**
   * Target KPI values from campaign_kpi. null when no matching row exists.
   * Frequency target has no matching actual — social facts have no reach column.
   */
  kpiTargets: KpiTargets | null;

  /** Plan fields for the plan CPV rate (C2). Set from the media plan line. */
  kpiPlanLine?: KpiReviewPlanLine | null;
  /**
   * CPV target for the KPI cells (C2): the plan rate the KPI review shows.
   * Saved `campaign_kpi.cpv` is ignored. Null when the line has no plan rate.
   */
  planCpvRate?: number | null;

  // --- Three-level breakdown for UI drill-down ---
  platformCampaigns: SocialPlatformCampaignBreakdown[];
  /** Daily spend for the 14 days ending on the counted day, oldest first (`recentDaily`). Unset on rows cached before it. */
  recentDaily?: number[];
};
