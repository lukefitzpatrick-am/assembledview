import "server-only";

import { adminPacingCountToISO, isIsoDay } from "@/lib/pacing/countTo";
import {
  getCachedAdServingPacingRows,
  getCachedDirectPacingRows,
  getCachedProgrammaticPacingRows,
  getCachedSearchPacingRows,
  getCachedSocialPacingRows,
  pacingScopeKey,
} from "@/lib/pacing/campaigns/pacingRowsCache";
import { computeRowKpiStatus } from "@/lib/pacing/kpi/computeKpiStatus";
import { computeProgrammaticRowKpiStatus } from "@/lib/pacing/programmatic/computeProgrammaticKpiStatus";
import { computeSocialRowKpiStatus } from "@/lib/pacing/social/computeSocialKpiStatus";
import {
  mapAdServingRowToOverviewItem,
  mapDirectLineToOverviewItem,
  mapSpendRowToOverviewItem,
  includeProgrammaticRowInOverview,
  summarizeOverviewItems,
} from "@/lib/pacing/overview/mapOverviewItems";
import {
  resolveOverviewClientScope,
  type OverviewClientScope,
} from "@/lib/pacing/overview/resolveOverviewClientScope";
import type {
  OverviewAttentionItem,
  OverviewChannel,
  OverviewPayload,
} from "@/lib/pacing/overview/types";
import { slugifyPlanClientName } from "@/lib/pacing/scope/resolveClientSlugs";
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

/** Leave headroom under route maxDuration so partial results can still serialize. */
export const OVERVIEW_SOURCE_TIMEOUT_MS = 45_000;

const ALL_CHANNELS: OverviewChannel[] = [
  "search",
  "social",
  "programmatic",
  "ad-serving",
  "direct",
];

type ChannelFetchers = {
  search: typeof getCachedSearchPacingRows;
  social: typeof getCachedSocialPacingRows;
  programmatic: typeof getCachedProgrammaticPacingRows;
  direct: typeof getCachedDirectPacingRows;
  adServing: typeof getCachedAdServingPacingRows;
};

const defaultFetchers: ChannelFetchers = {
  search: getCachedSearchPacingRows,
  social: getCachedSocialPacingRows,
  programmatic: getCachedProgrammaticPacingRows,
  direct: getCachedDirectPacingRows,
  adServing: getCachedAdServingPacingRows,
};

export function withSourceTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: OverviewChannel
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new Error(`[pacing/overview] ${label} timed out after ${ms}ms`)
      );
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export type BuildOverviewPayloadArgs = {
  asOfDate?: string;
  /**
   * Last day counted (P1). Defaults to the day before `asOfDate`, like the
   * channel tabs. `asOfDate` still decides which clients and lines are live.
   */
  countToDate?: string;
  /**
   * Auth access set; null = admin. Passed through to the same cached channel
   * fetchers the per-channel tabs use (same scope key / cache entry).
   */
  allowedClientSlugs: Set<string> | null;
  clientSlug?: string | null;
  page?: number;
  pageSize?: number;
  /** Per-source timeout; defaults to OVERVIEW_SOURCE_TIMEOUT_MS. */
  sourceTimeoutMs?: number;
};

/**
 * Time a source promise and log wall-clock latency (start → settle).
 * Used to compare Overview fan-out vs per-tab `/api/pacing/campaigns`.
 */
export function withSourceTiming<T>(
  promise: Promise<T>,
  label: OverviewChannel,
  meta: { scopeKey: string; timeoutMs: number }
): Promise<T> {
  const started = Date.now();
  console.info("[pacing/overview] source start", {
    channel: label,
    scopeKey: meta.scopeKey,
    timeoutMs: meta.timeoutMs,
    t0: started,
  });
  return promise.then(
    (value) => {
      const ms = Date.now() - started;
      console.info("[pacing/overview] source end", {
        channel: label,
        scopeKey: meta.scopeKey,
        outcome: "fulfilled",
        ms,
      });
      return value;
    },
    (err) => {
      const ms = Date.now() - started;
      console.info("[pacing/overview] source end", {
        channel: label,
        scopeKey: meta.scopeKey,
        outcome: "rejected",
        ms,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  );
}

/**
 * Portfolio Overview: UNION of the same 4h cached channel fetchers the
 * channel tabs use (same auth `allowedClientSlugs` / cache key). KPI tiles
 * cover the live-in-window portfolio from resolveOverviewClientScope;
 * attention lists are filtered to the current page. Tolerant of individual
 * source failures (allSettled + timeout → partial 200).
 */
export async function buildOverviewPayload(
  args: BuildOverviewPayloadArgs,
  deps?: {
    resolveScope?: (
      a: BuildOverviewPayloadArgs & { asOfDate: string }
    ) => Promise<OverviewClientScope>;
    fetchers?: Partial<ChannelFetchers>;
  }
): Promise<OverviewPayload> {
  const asOfDate = args.asOfDate?.trim() || getMelbourneTodayISO();
  // P1: count to the day before the view day, same as the channel tabs.
  const countToDate = isIsoDay(args.countToDate)
    ? args.countToDate
    : adminPacingCountToISO(asOfDate);
  const sourceTimeoutMs = args.sourceTimeoutMs ?? OVERVIEW_SOURCE_TIMEOUT_MS;
  const fetchers: ChannelFetchers = { ...defaultFetchers, ...deps?.fetchers };

  const scope = await (deps?.resolveScope ??
    ((a) =>
      resolveOverviewClientScope({
        asOfDate: a.asOfDate,
        accessAllowedClientSlugs: a.allowedClientSlugs,
        clientSlug: a.clientSlug,
        page: a.page,
        pageSize: a.pageSize,
      })))({ ...args, asOfDate });

  // Same auth scope the Search/Social/… tabs pass into getCached* — so Overview
  // hits the warm `"all"` (admin) or access-Set cache entry instead of a cold
  // live-slug-joined key that never matches the tabs.
  const fetcherSlugs = args.allowedClientSlugs;
  const fetcherScopeKey = pacingScopeKey(fetcherSlugs);
  const portfolioSlugSet = scope.clientSlugs;
  const pageSlugSet = new Set(scope.pageSlugs);

  console.info("[pacing/overview] fan-out begin", {
    asOfDate,
    countToDate,
    fetcherScopeKey,
    portfolioClientCount: portfolioSlugSet.size,
    pageClientCount: pageSlugSet.size,
    sourceTimeoutMs,
  });

  const timed = (label: OverviewChannel, promise: Promise<unknown>) =>
    withSourceTimeout(
      withSourceTiming(promise, label, {
        scopeKey: fetcherScopeKey,
        timeoutMs: sourceTimeoutMs,
      }),
      sourceTimeoutMs,
      label
    );

  const settled = await Promise.allSettled([
    // Same cache entries as the channel tabs (view day + count-to day).
    timed("search", fetchers.search(asOfDate, fetcherSlugs, countToDate)),
    timed("social", fetchers.social(asOfDate, fetcherSlugs, countToDate)),
    timed("programmatic", fetchers.programmatic(asOfDate, fetcherSlugs, countToDate)),
    timed("direct", fetchers.direct(asOfDate, fetcherSlugs, false, countToDate)),
    timed("ad-serving", fetchers.adServing(asOfDate, fetcherSlugs, countToDate)),
  ]);

  const channelOrder: OverviewChannel[] = [
    "search",
    "social",
    "programmatic",
    "direct",
    "ad-serving",
  ];

  const inPortfolio = (clientName: string) =>
    portfolioSlugSet.has(slugifyPlanClientName(clientName));

  const availableSources: OverviewChannel[] = [];
  const unavailableSources: OverviewChannel[] = [];
  const items: OverviewAttentionItem[] = [];
  let kpiPending = 0;

  for (let i = 0; i < settled.length; i++) {
    const channel = channelOrder[i]!;
    const result = settled[i]!;
    if (result.status === "rejected") {
      unavailableSources.push(channel);
      console.warn(
        "[pacing/overview] source unavailable",
        channel,
        result.reason instanceof Error ? result.reason.message : result.reason
      );
      continue;
    }
    availableSources.push(channel);
    const value = result.value;

    if (channel === "search") {
      const search = value as Awaited<ReturnType<typeof getCachedSearchPacingRows>>;
      for (const row of search ?? []) {
        if (!inPortfolio(row.clientName)) continue;
        items.push(
          mapSpendRowToOverviewItem(
            "search",
            {
              clientName: row.clientName,
              campaignName: row.campaignName,
              mbaNumber: row.mbaNumber,
              lineItemId: row.lineItemId,
              currentBurst: row.currentBurst,
              spendToDateCurrentBurst: row.spendToDateCurrentBurst,
              spendYesterday: row.spendYesterday,
              impressions: row.impressions,
              clicks: row.clicks,
              conversions: row.conversions,
              revenue: row.revenue,
              campaignEnded: row.campaignEnded === true,
              spendToDateLineTotal: row.spendToDateLineTotal,
              totalLineItemBudget: row.totalLineItemBudget,
            },
            countToDate
          )
        );
        if (computeRowKpiStatus(row) === "kpi-pending") kpiPending += 1;
      }
    } else if (channel === "social") {
      const social = value as Awaited<ReturnType<typeof getCachedSocialPacingRows>>;
      for (const row of social ?? []) {
        if (!inPortfolio(row.clientName)) continue;
        items.push(
          mapSpendRowToOverviewItem(
            "social",
            {
              clientName: row.clientName,
              campaignName: row.campaignName,
              mbaNumber: row.mbaNumber,
              lineItemId: row.lineItemId,
              currentBurst: row.currentBurst,
              spendToDateCurrentBurst: row.spendToDateCurrentBurst,
              spendYesterday: row.spendYesterday,
              impressions: row.impressions,
              clicks: row.clicks,
              conversions: 0,
              revenue: 0,
              campaignEnded: row.campaignEnded === true,
              spendToDateLineTotal: row.spendToDateLineTotal,
              totalLineItemBudget: row.totalLineItemBudget,
            },
            countToDate
          )
        );
        if (computeSocialRowKpiStatus(row) === "kpi-pending") kpiPending += 1;
      }
    } else if (channel === "programmatic") {
      const programmatic = value as Awaited<
        ReturnType<typeof getCachedProgrammaticPacingRows>
      >;
      for (const row of programmatic ?? []) {
        if (!inPortfolio(row.clientName)) continue;
        if (!includeProgrammaticRowInOverview(row)) continue;
        items.push(
          mapSpendRowToOverviewItem(
            "programmatic",
            {
              clientName: row.clientName,
              campaignName: row.campaignName,
              mbaNumber: row.mbaNumber,
              lineItemId: row.lineItemId,
              currentBurst: row.currentBurst,
              spendToDateCurrentBurst: row.spendToDateCurrentBurst,
              spendYesterday: row.spendYesterday,
              impressions: row.impressions,
              clicks: row.clicks,
              conversions: 0,
              revenue: 0,
              campaignEnded: row.campaignEnded === true,
              spendToDateLineTotal: row.spendToDateLineTotal,
              totalLineItemBudget: row.totalLineItemBudget,
            },
            countToDate
          )
        );
        if (computeProgrammaticRowKpiStatus(row) === "kpi-pending") kpiPending += 1;
      }
    } else if (channel === "direct") {
      const direct = value as Awaited<ReturnType<typeof getCachedDirectPacingRows>>;
      for (const group of direct ?? []) {
        if (!inPortfolio(group.clientName)) continue;
        for (const line of group.lineItems) {
          items.push(
            mapDirectLineToOverviewItem({
              clientName: group.clientName,
              campaignName: group.campaignName,
              mbaNumber: group.mbaNumber,
              lineItemId: line.lineItemId,
              lineItemName: line.lineItemName,
              lineItemStatus: line.lineItemStatus,
              burstStatuses: line.bursts.map((b) => b.status),
              bookedCost: line.totalBudget,
              spentCost: line.totalActual,
            })
          );
        }
      }
    } else {
      const adServing = value as Awaited<
        ReturnType<typeof getCachedAdServingPacingRows>
      >;
      for (const row of adServing ?? []) {
        if (!inPortfolio(row.clientName)) continue;
        items.push(
          mapAdServingRowToOverviewItem({
            clientName: row.clientName,
            campaignName: row.campaignName,
            mbaNumber: row.mbaNumber,
            lineItemId: row.lineItemId,
            lineItemLabel: row.creative || row.lineItemId,
            lineItemStatus: row.lineItemStatus,
            ...(row.deliverySource ? { deliverySource: row.deliverySource } : {}),
          })
        );
      }
    }
  }

  // Preserve canonical channel order in available/unavailable lists
  const orderIndex = new Map(ALL_CHANNELS.map((c, idx) => [c, idx]));
  availableSources.sort(
    (a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0)
  );
  unavailableSources.sort(
    (a, b) => (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0)
  );

  const summarized = summarizeOverviewItems(items, kpiPending);

  const onPage = (item: OverviewAttentionItem) =>
    pageSlugSet.has(slugifyPlanClientName(item.clientName));

  return {
    counts: summarized.counts,
    underperforming: summarized.underperforming.filter(onPage),
    overPacing: summarized.overPacing.filter(onPage),
    aheadOnDelivery: summarized.aheadOnDelivery.filter(onPage),
    asOfDate,
    countToDate,
    availableSources,
    unavailableSources,
    scope: {
      page: scope.page,
      pageSize: scope.pageSize,
      totalClients: scope.totalClients,
      clientSlugs: scope.pageSlugs,
      hasMore: scope.hasMore,
    },
  };
}
