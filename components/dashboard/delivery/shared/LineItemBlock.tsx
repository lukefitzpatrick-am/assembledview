import { plannedFromCards } from "@/lib/delivery/clientPace"
import { DeliveryPacingChart } from "@/components/dashboard/delivery/common/DeliveryPacingChart"
import type { TargetCurvePoint } from "@/lib/kpi/deliveryTargetCurve"
import type { ProgressCardProps } from "./ProgressCard"
import type { KpiBandProps } from "./KpiBand"
import { NumbersRow } from "./NumbersRow"
import type { DeliveryDailyChartSeries } from "@/components/dashboard/delivery/common/DeliveryDailyChart"
import { ChannelDailyChart } from "@/components/dashboard/delivery/common/ChannelDailyChart"
import { LineCreativeBesideChart } from "@/components/dashboard/campaign/LineCreativePanel"
import {
  LineEntityBreakdownTable,
  type EntityBreakdownNoun,
  type EntityBreakdownRow,
} from "./EntityBreakdownTable"
import { clientLinePillText } from "./clientLineLabels"

type CumulativeChart = {
  kind: "cumulative-vs-target"
  targetCurve: TargetCurvePoint[]
  cumulativeActual: Array<{ date: string; actual: number }>
  asAtDate: string | null
  deliverableLabel: string
  brandColour?: string
}

type DailyChart = {
  kind: "daily-delivery"
  /** Daily rows. Each row has `date` plus one numeric field per series key. */
  daily: Array<Record<string, string | number>>
  /** Series to plot, in legend order. */
  series: DeliveryDailyChartSeries[]
  asAtDate: string | null
  brandColour?: string
  /** Line start and end (earliest burst start, latest burst end). Sets the chart window. */
  lineDates?: { startISO: string | null; endISO: string | null }
  /** Line start (ISO). Set by fitSectionCharts; wins over the block's campaign `startsOn`. */
  startsOn?: string | null
}

export type LineItemChart = CumulativeChart | DailyChart

export interface LineItemBlockProps {
  /** Line item display name. */
  name: string
  /** Unclamped name for hover title when `name` is truncated. */
  fullName?: string
  /** Optional platform pill text, e.g. "cpm" or "Meta". */
  platform?: string
  /** Campaign start (ISO). Forwarded to the daily chart empty state. */
  startsOn?: string | null
  /** Two ProgressCards (spend, deliverable) for this line item. */
  progressCards: [ProgressCardProps, ProgressCardProps]
  kpiBand: KpiBandProps
  chart: LineItemChart
  /** Plan line id. Creative rows for this id render beside the daily chart. */
  lineItemId?: string
  /** MBA and channel key for the line chart PNG and CSV file stem. */
  exportName?: { mba: string; channel: string }
  /** Delivered entity actuals (search ad groups / CM360 placements). No planned. */
  entityBreakdown?: {
    rows: EntityBreakdownRow[]
    knownPlanLineIds: string[]
    entityNoun: EntityBreakdownNoun
    columns: "spend" | "delivery"
  }
}

export function LineItemBlock({
  name,
  fullName,
  platform,
  startsOn,
  progressCards,
  kpiBand,
  chart,
  lineItemId,
  exportName,
  entityBreakdown,
  colour = "var(--av-chart-1)",
  partnerFile,
  showName = true,
  flight,
}: LineItemBlockProps & {
  /** Media type colour for bars (Q481). */
  colour?: string
  /** The channel reads a partner file: $0 spend with delivery is "not reported" (Q484). */
  partnerFile?: boolean
  /** Off inside a line items table, where the row already names the line. */
  showName?: boolean
  /** Fallback flight for the planned daily line when the chart has no line dates. */
  flight?: { startISO: string; endISO: string }
}) {
  const pill = clientLinePillText(platform)
  const startISO = (chart.kind === "daily-delivery" ? chart.lineDates?.startISO : null) ?? flight?.startISO ?? startsOn ?? ""
  const endISO = (chart.kind === "daily-delivery" ? chart.lineDates?.endISO : null) ?? flight?.endISO ?? ""
  return (
    <div className="space-y-4">
      {showName ? (
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold" title={fullName ?? name}>
            {name}
          </h4>
          {pill ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {pill}
            </span>
          ) : null}
        </div>
      ) : null}
      <NumbersRow cards={progressCards} tiles={kpiBand.tiles} colour={colour} partnerFile={partnerFile} />
      <LineCreativeBesideChart lineItemId={lineItemId}>
        {chart.kind === "cumulative-vs-target" ? (
          <DeliveryPacingChart
            targetCurve={chart.targetCurve}
            cumulativeActual={chart.cumulativeActual}
            asAtDate={chart.asAtDate}
            deliverableLabel={chart.deliverableLabel}
            brandColour={chart.brandColour}
          />
        ) : (
          <ChannelDailyChart
            daily={chart.daily}
            colour={colour}
            startISO={startISO}
            endISO={endISO}
            planned={plannedFromCards(progressCards)}
            asAtDate={chart.asAtDate}
            startsOn={chart.startsOn ?? startsOn}
            size="line"
            exportName={exportName}
            lineSeries={chart.series.find((s) => s.yAxis === "right")}
          />
        )}
      </LineCreativeBesideChart>
      {entityBreakdown && entityBreakdown.rows.length > 0 ? (
        <LineEntityBreakdownTable
          lineItemId={lineItemId}
          rows={entityBreakdown.rows}
          knownPlanLineIds={entityBreakdown.knownPlanLineIds}
          entityNoun={entityBreakdown.entityNoun}
          columns={entityBreakdown.columns}
        />
      ) : null}
    </div>
  )
}
