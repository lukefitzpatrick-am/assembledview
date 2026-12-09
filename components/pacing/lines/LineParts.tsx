"use client"

import Link from "next/link"
import { ArrowDown, ArrowUp, CheckCircle2, CircleSlash, Clock, TriangleAlert, XCircle } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { useIsAdmin } from "@/contexts/AuthContext"
import { useCampaignDetail } from "@/components/pacing/detail/CampaignDetailContext"
import { useScenarioPlanner } from "@/components/pacing/scenario/ScenarioPlannerContext"
import type { Tone } from "@/lib/design/status"
import { formatFixedCostFromLabel } from "@/lib/mediaplan/fixedCostFrom"
import { budgetUsedPct } from "@/lib/money/rates"
import { formatCount, formatRateMoney, formatWholeMoney, ratioOrDash } from "@/lib/pacing/channel/lineCardFormat"
import type { LineCardKpi, LineCardModel } from "@/lib/pacing/channel/lineCardTypes"
import { lineDeepDiveHref } from "@/lib/pacing/lines/lineDeepDive"
import type { PlatformLevel } from "@/lib/pacing/lines/platformLevels"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { cn } from "@/lib/utils"

type PaceKey = LineCardModel["pace"] | "not_started"

/** Design guide section 5: icon, word and colour together. Ahead is amber, not green. */
const PACE: Record<PaceKey, { tone: Tone; label: string; icon: LucideIcon }> = {
  on_track: { tone: "action", label: "On track", icon: CheckCircle2 },
  behind: { tone: "attention", label: "Behind", icon: ArrowDown },
  ahead: { tone: "attention", label: "Ahead", icon: ArrowUp },
  over_pacing: { tone: "critical", label: "Over pacing", icon: TriangleAlert },
  no_data: { tone: "critical", label: "No delivery", icon: CircleSlash },
  not_started: { tone: "neutral", label: "Not started", icon: Clock },
}

function paceKey(line: LineCardModel): PaceKey {
  return line.sourceState === "not_started" ? "not_started" : line.pace
}

export function PaceBadge({ line }: { line: LineCardModel }) {
  const { tone, label, icon: Icon } = PACE[paceKey(line)]
  return (
    <Badge variant={tone} size="sm" className="shrink-0 gap-1">
      <Icon aria-hidden className="h-3 w-3" />
      {label}
    </Badge>
  )
}

const BAR_FILL: Record<PaceKey, string> = {
  on_track: "fill-tone-action",
  behind: "fill-tone-attention",
  ahead: "fill-tone-attention",
  over_pacing: "fill-tone-critical",
  no_data: "fill-tone-critical",
  not_started: "fill-muted-foreground/40",
}

/**
 * Bullet graph (design guide section 3). Track = booked, bar = delivered,
 * black tick = expected, light green zone = 90 to 110% of expected.
 */
export function PacingBullet({ line, width = 200 }: { line: LineCardModel; width?: number }) {
  const h = 18
  const pct = Number.isFinite(line.linePct) ? line.linePct : 0
  // Counts-only lines have no dollars: draw on shares of the flight instead.
  const counts = line.verificationOnly || !(line.budget > 0)
  const booked = counts ? 100 : line.budget
  const exp = counts ? Math.min(100, Math.max(0, line.timePct)) : line.expectedToDate
  const delivered = counts ? (exp * pct) / 100 : line.spend
  const x = (v: number) => Math.max(0, Math.min(1, v / booked)) * width
  const label = `Delivered ${Math.round(pct)}% of expected. Expected ${Math.round(budgetUsedPct(exp, booked))}% of booked by now.`
  return (
    <svg width={width} height={h} role="img" aria-label={label} className="block max-w-full">
      <rect x={0} y={h / 2 - 5} width={width} height={10} rx={5} className="fill-border" />
      {exp > 0 ? (
        <rect x={x(exp * 0.9)} y={h / 2 - 5} width={Math.max(0, x(exp * 1.1) - x(exp * 0.9))} height={10} className="fill-tone-action/20" />
      ) : null}
      <rect x={0} y={h / 2 - 3} width={Math.max(2, x(delivered))} height={6} rx={3} className={BAR_FILL[paceKey(line)]} />
      {exp > 0 ? <rect x={x(exp) - 1} y={1} width={2} height={h - 2} className="fill-foreground" /> : null}
    </svg>
  )
}

/** KPI chip: tick or cross, name, actual, "target x". No target is dashed and says so. */
export function KpiChips({ kpis }: { kpis: LineCardKpi[] }) {
  if (kpis.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-1" aria-label="KPIs against target">
      {kpis.map((kpi) => {
        const noTarget = !kpi.target || kpi.status === "no-target"
        const off = kpi.status === "off-target"
        const ok = kpi.status === "on-track"
        return (
          <li
            key={kpi.label}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
              noTarget && "border-dashed text-muted-foreground",
              off && "border-tone-critical/40 bg-tone-critical-bg text-tone-critical-fg",
              ok && "border-border",
            )}
          >
            {ok ? <CheckCircle2 aria-hidden className="h-3 w-3 text-tone-action" /> : null}
            {off ? <XCircle aria-hidden className="h-3 w-3 text-tone-critical" /> : null}
            <span className="font-medium">{kpi.label}</span>
            {kpi.delivered ? <span className="tabular-nums">{kpi.delivered}</span> : null}
            <span className="text-muted-foreground">
              {noTarget ? "no target set" : `${kpi.source === "benchmark" ? "benchmark" : "target"} ${kpi.target}`}
            </span>
            {off ? <span className="sr-only">(off target)</span> : null}
            {ok ? <span className="sr-only">(on target)</span> : null}
          </li>
        )
      })}
    </ul>
  )
}

/** Open line, Plan a scenario (when the planner is on) and Open campaign. */
export function LineActions({ line, showOpenLine = true }: { line: LineCardModel; showOpenLine?: boolean }) {
  const detail = useCampaignDetail()
  const planner = useScenarioPlanner()
  return (
    <div className="flex flex-wrap gap-2">
      {showOpenLine ? (
        <Button asChild size="sm" variant="outline">
          <Link href={lineDeepDiveHref(line)}>Open line</Link>
        </Button>
      ) : null}
      {planner ? (
        <Button type="button" size="sm" variant="outline" onClick={() => planner.open(line.mba, { lineItemId: line.lineItemId })}>
          Plan a scenario
        </Button>
      ) : null}
      {detail ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => detail.open(line.mba)}>
          Open campaign
        </Button>
      ) : (
        <Button asChild size="sm" variant="ghost">
          <a href={`/dashboard/${line.clientSlug}/${line.mba}`}>Open campaign</a>
        </Button>
      )}
    </div>
  )
}

export const CHANNEL_LABEL: Record<LineCardModel["channel"], string> = {
  search: "Search",
  social: "Social",
  programmatic: "Programmatic",
  direct: "Direct digital",
  "ad-serving": "Ad serving",
}

/**
 * The organisation's channel order (Luke, 9 Dec): Search, Social,
 * Programmatic, Direct digital. Ad serving (verification counts) comes last.
 * Today and By channel group lines in this order.
 */
export const CHANNEL_ORDER = ["search", "social", "programmatic", "direct", "ad-serving"] as const satisfies readonly LineCardModel["channel"][]
// Fails to compile if a channel is added without a place in the order (it would vanish from Today and By channel).
const ORDER_COVERS_EVERY_CHANNEL: Exclude<LineCardModel["channel"], (typeof CHANNEL_ORDER)[number]> extends never ? true : never = true
void ORDER_COVERS_EVERY_CHANNEL

/** FC11/FC12: the line reports fixed cost from a day. Staff only: clients never see the basis change. */
export function FixedCostFromNote({ line }: { line: LineCardModel }) {
  const isStaff = useIsAdmin()
  if (!line.fixedCostFrom || !isStaff) return null
  return (
    <p className="text-xs text-muted-foreground" data-testid="fixed-cost-from-note">
      Fixed cost from {formatFixedCostFromLabel(line.fixedCostFrom)}. Earlier days show actual delivery.
    </p>
  )
}

function LevelRow({ level, lineSpend, depth }: { level: PlatformLevel; lineSpend: number; depth: 0 | 1 }) {
  const share = lineSpend > 0 ? budgetUsedPct(level.spend, lineSpend) : null
  const ctr = level.impressions > 0 ? level.clicks / level.impressions : null
  const cpc = level.clicks > 0 ? level.spend / level.clicks : null
  return (
    <tr className="border-t border-border">
      <th scope="row" className={cn("px-3 py-1.5 text-left", depth === 0 ? "font-medium" : "pl-8 font-normal")}>
        {level.name}
      </th>
      <td className="px-3 py-1.5 text-right tabular-nums">{formatWholeMoney(level.spend)}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{share == null ? "—" : `${Math.round(share)}%`}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{formatCount(level.impressions)}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{formatCount(level.clicks)}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{ratioOrDash(ctr)}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{formatRateMoney(cpc)}</td>
    </tr>
  )
}

/** Q157 phase 1: platform campaign, then ad set or ad group. A table with a share column, not a pie. */
export function PlatformLevelsTable({ line }: { line: PacingLine }) {
  // Shares only add up against actual platform spend; modelled or reported spend shows a dash.
  const shareOf = line.spendMode === "actual" ? line.spend : 0
  if (!line.levels?.length) return <p className="text-sm text-muted-foreground">No platform breakdown for this line.</p>
  return (
    <table className="w-full text-xs">
      <caption className="sr-only">Platform breakdown for {line.lineItemId}</caption>
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="px-3 py-1.5 text-left font-medium">Platform campaign, then ad set or ad group</th>
          <th scope="col" className="px-3 py-1.5 text-right font-medium">Spend</th>
          <th scope="col" className="px-3 py-1.5 text-right font-medium">Share of line</th>
          <th scope="col" className="px-3 py-1.5 text-right font-medium">Impressions</th>
          <th scope="col" className="px-3 py-1.5 text-right font-medium">Clicks</th>
          <th scope="col" className="px-3 py-1.5 text-right font-medium">CTR</th>
          <th scope="col" className="px-3 py-1.5 text-right font-medium">CPC</th>
        </tr>
      </thead>
      <tbody>
        {line.levels.flatMap((campaign) => [
          <LevelRow key={campaign.id} level={campaign} lineSpend={shareOf} depth={0} />,
          ...(campaign.children ?? []).map((child) => (
            <LevelRow key={`${campaign.id}:${child.id}`} level={child} lineSpend={shareOf} depth={1} />
          )),
        ])}
      </tbody>
    </table>
  )
}

/**
 * The line's last 14 days, ending on the counted day: spend, or impressions on
 * a counts-only line. Only on lines whose daily rows add up to the card
 * (`recentDaily` is unset otherwise). The label carries the figures. A plain
 * 14-point SVG, not the Recharts `Sparkline`: the grid can hold hundreds of
 * rows and a chart container each would cost a resize observer per row.
 * Same stroke as the design-system sparkline (`--av-chart-1`, 2px).
 */
const SPARK_W = 96
const SPARK_H = 24

/** Polyline points inside a 2px inset; a flat series sits on the baseline. */
function sparkPoints(days: number[]): string {
  const max = Math.max(...days, 0)
  const step = (SPARK_W - 4) / Math.max(days.length - 1, 1)
  return days
    .map((value, i) => {
      const y = max > 0 ? SPARK_H - 2 - (Math.max(value, 0) / max) * (SPARK_H - 4) : SPARK_H - 2
      return `${(2 + i * step).toFixed(1)},${y.toFixed(1)}`
    })
    .join(" ")
}

export function RecentDailySparkline({ line }: { line: PacingLine }) {
  const days = line.recentDaily
  if (!days?.length) return null
  const total = days.reduce((sum, value) => sum + value, 0)
  const label = line.verificationOnly
    ? `Impressions over the last ${days.length} days: ${formatCount(total)} in total`
    : `Spend over the last ${days.length} days: ${formatWholeMoney(total)} in total`
  return (
    <span role="img" aria-label={label} title={label} className="ml-auto block w-fit">
      <svg width={SPARK_W} height={SPARK_H} aria-hidden="true" focusable="false">
        <polyline
          points={sparkPoints(days)}
          fill="none"
          stroke="var(--av-chart-1)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </span>
  )
}
