import type { DeliveryDailyChartSeries } from "../common/DeliveryDailyChart"
import type { ProgressCardProps } from "../shared/ProgressCard"
import type { KpiBandProps } from "../shared/KpiBand"
import type { LineItemBlockProps } from "../shared/LineItemBlock"

/**
 * Identity for a channel section. The icon is rendered by ChannelSection.
 * `digital-display` | `digital-video` | `digital-audio` | `bvod` are Direct
 * Booked Digital (CM360 counts; spend is estimated from the plan rate). `plan-only` is classified plan
 * lines with no live delivery adapter yet (unclassified social, unmapped
 * programmatic, Reddit or Pinterest with no SOCIAL_PACING_FACT rows).
 */
export type ChannelKey =
  | "social-meta"
  | "social-tiktok"
  | "social-reddit"
  | "social-pinterest"
  | "search"
  | "programmatic-display"
  | "programmatic-video"
  | "programmatic-ooh"
  | "programmatic-bvod"
  | "programmatic-audio"
  | "digital-display"
  | "digital-video"
  | "digital-audio"
  | "bvod"
  | "assumed-spend"
  | "plan-only"

/**
 * Connection pill rendered in the channel header. Indicates which platform
 * data source is wired up.
 */
export interface ConnectionPill {
  label: string
  /** Tone hint, e.g. "meta", "tiktok", "google-ads", "dv360". */
  tone: string
}

/**
 * Aggregate-scope KPI surface for the channel header.
 */
export interface ChannelAggregate {
  /** "Total spend $35,763" style summary chips above the progress cards. */
  summaryChips: Array<{ label: string; value: string; caption?: string }>
  /**
   * [spend, deliverable]. Programmatic and social add one deliverable card per
   * unit when their lines mix units (C-41).
   */
  progressCards: [ProgressCardProps, ProgressCardProps, ...ProgressCardProps[]]
  /** Unified KPI band rolled up across all line items in this channel. */
  kpiBand: KpiBandProps
  /** Aggregate daily delivery chart inputs. */
  chart: {
    daily: Array<Record<string, string | number>>
    series: DeliveryDailyChartSeries[]
    asAtDate: string | null
    brandColour?: string
    /** Earliest line start (ISO). Set by fitSectionCharts for the empty state. */
    startsOn?: string | null
  }
}

/**
 * What a channel adapter returns for one campaign + channel combination.
 */
export interface ChannelSectionData {
  key: ChannelKey
  title: string
  /** ISO date strings used for the date range pill. */
  dateRange: { startISO: string; endISO: string }
  /** Last-synced timestamp, used in the header. */
  lastSyncedAt: Date | null
  connections: ConnectionPill[]
  /** Media-type colour from getMediaColor. Used as accent throughout. */
  mediaTypeColour: string
  aggregate: ChannelAggregate
  /**
   * Per-line-item blocks, in the order they should render inside the
   * accordion. Empty array hides the line items section entirely.
   */
  lineItems: Array<{
    /** Stable id for accordion expansion state. */
    id: string
    block: LineItemBlockProps
    /**
     * B30: "assumed" marks an assumed-spend line shown beside delivered lines
     * in a Direct Booked Digital section. Coverage counts those dollars from
     * its assumed lines instead, so it skips these rows. HF2 (C-183): every
     * row of a Direct Booked Digital Assumed spend section (no delivery in the
     * container) carries it too; coverage reads those cards and does not add
     * the assumed lines again. Unset everywhere else.
     */
    basis?: "assumed"
  }>
}
