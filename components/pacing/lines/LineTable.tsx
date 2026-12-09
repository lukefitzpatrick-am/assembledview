"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import type { MouseEvent, ReactNode } from "react"
import { CheckCircle2, ChevronRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import {
  CHANNEL_LABEL,
  FixedCostFromNote,
  KpiChips,
  PaceBadge,
  PacingBullet,
  RecentDailySparkline,
} from "@/components/pacing/lines/LineParts"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import { lineDaysLeft } from "@/lib/pacing/channel/lineCardPace"
import { dollarLines } from "@/lib/pacing/lines/campaignOverview"
import { kpiChipsForLine, type LineIssue } from "@/lib/pacing/lines/lineIssues"
import type { PacingLine } from "@/lib/pacing/lines/types"
import { cn } from "@/lib/utils"

/**
 * The channel table design from top option 4 (Q181 to Q183): one rounded
 * card, a header row, then one row per line with light dividers. Used by
 * By channel, Today and the campaign overview.
 */
export function LineTableCard({
  id,
  title,
  count,
  pill,
  right,
  children,
}: {
  id?: string
  title: string
  count?: string
  pill?: ReactNode
  right?: ReactNode
  children: ReactNode
}) {
  const headingId = id ? `${id}-heading` : undefined
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-24 overflow-hidden rounded-card border border-border bg-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3">
        <h2 id={headingId} className="text-base font-semibold">
          {title}
        </h2>
        {count ? <span className="text-sm text-muted-foreground">{count}</span> : null}
        {pill}
        {right ? <span className="ml-auto text-sm tabular-nums text-muted-foreground">{right}</span> : null}
      </header>
      <div className="overflow-x-auto">{children}</div>
    </section>
  )
}

/** "All on track" or "N to fix", for a card header. */
export function FixPill({ toFix }: { toFix: number }) {
  return toFix > 0 ? (
    <Badge variant="attention" size="sm">
      {toFix} to fix
    </Badge>
  ) : (
    <Badge variant="action" size="sm" className="gap-1">
      <CheckCircle2 aria-hidden className="h-3 w-3" />
      All on track
    </Badge>
  )
}

/** "$X of $Y booked" over the dollar lines (the campaign overview's rule); counts-only lines have no spend. */
export function bookedLabel(lines: PacingLine[]): string {
  const money = dollarLines(lines)
  if (money.length === 0) return "Counts only, no spend"
  const spent = money.reduce((sum, line) => sum + line.spend, 0)
  const booked = money.reduce((sum, line) => sum + line.budget, 0)
  return `${formatWholeMoney(spent)} of ${formatWholeMoney(booked)} booked`
}

/** The line's own name: its targeting, else the platform, else the channel. */
export function lineName(line: PacingLine): string {
  return line.targeting.trim() || line.platform || CHANNEL_LABEL[line.channel]
}

export type LineTableRow = {
  line: PacingLine
  issue: LineIssue | null
  /** Where clicking the row goes. */
  href: string
}

type Variant = "channel" | "today" | "campaign"

const HEAD = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground"

/**
 * Clicks on a link, button or menu inside the row keep their own job. A menu
 * renders in a portal, but React still bubbles its clicks to the row. A
 * modifier click or a text selection is not a "go there" either.
 */
function rowShouldOpen(event: MouseEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return false
  if ((event.target as HTMLElement).closest("a,button,[role=menu],[role=menuitem],input,summary")) return false
  return !window.getSelection()?.toString()
}

/**
 * One table of lines. channel: Line, Status, Delivered against expected,
 * Spent of booked, KPIs, Last 14 days, Days left (top option 4 as mocked).
 * today: the last two give way to What to do (`todo`). campaign: adds Open line.
 * The whole row opens `href`; the line name is the keyboard link.
 */
export function LineTable({
  rows,
  asOf,
  variant,
  caption,
  highlight,
  todo,
  tint = true,
}: {
  rows: LineTableRow[]
  asOf: string
  variant: Variant
  caption: string
  /** Line id to mark as the one the person came from. */
  highlight?: string
  todo?: (row: LineTableRow) => ReactNode
  /** Tint rows that need action. Off on Today, where every row does. */
  tint?: boolean
}) {
  const router = useRouter()
  const today = variant === "today"
  return (
    <table className="w-full min-w-[1040px] table-fixed border-collapse text-sm">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col className="w-[24%]" />
        <col className="w-[10%]" />
        <col className="w-[16%]" />
        <col className="w-[13%]" />
        <col className={today ? "w-[17%]" : "w-[19%]"} />
        {today ? (
          <col className="w-[20%]" />
        ) : (
          <>
            <col className="w-[10%]" />
            <col className="w-[8%]" />
          </>
        )}
      </colgroup>
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className={HEAD}>Line</th>
          <th scope="col" className={HEAD}>Status</th>
          <th scope="col" className={HEAD}>Delivered against expected</th>
          <th scope="col" className={cn(HEAD, "text-right")}>Spent of booked</th>
          <th scope="col" className={HEAD}>KPIs</th>
          {today ? (
            <th scope="col" className={HEAD}>What to do</th>
          ) : (
            <>
              <th scope="col" className={cn(HEAD, "text-right")}>Last 14 days</th>
              <th scope="col" className={cn(HEAD, "text-right")}>{variant === "campaign" ? <span className="sr-only">Open line</span> : "Days left"}</th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { line, issue, href } = row
          const daysLeft = lineDaysLeft(line.lineStart, line.lineEnd, asOf)
          const stake = issue?.moneyAtStake
          const highlighted = highlight != null && highlight.toLowerCase() === line.lineItemId.toLowerCase()
          return (
            <tr
              key={`${line.channel}:${line.lineItemId}`}
              onClick={(event) => {
                if (rowShouldOpen(event)) router.push(href)
              }}
              aria-current={highlighted ? "true" : undefined}
              ref={highlighted ? (row) => row?.scrollIntoView({ block: "center" }) : undefined}
              className={cn(
                "cursor-pointer border-b border-border align-middle last:border-b-0 hover:bg-muted/40",
                tint && issue?.urgency === "fix" && "bg-tone-critical-bg",
                tint && issue?.urgency === "watch" && "bg-tone-attention-bg",
                highlighted && "outline outline-2 -outline-offset-2 outline-foreground",
              )}
            >
              <th scope="row" className="px-3 py-3 text-left font-normal">
                <Link href={href} className="block font-medium leading-snug underline-offset-4 hover:underline">
                  {lineName(line)}
                </Link>
                <span className="block truncate text-xs text-muted-foreground">
                  <span className="font-mono">{line.lineItemId}</span>
                  {variant === "campaign" ? ` · ${CHANNEL_LABEL[line.channel]}` : ` · ${line.campaignName}`}
                  {today ? ` · ${line.client}` : ""}
                  {line.spendMode === "estimated" ? " · Estimated" : ""}
                  {line.ended ? " · Ended" : ""}
                </span>
                {today && issue ? <span className="mt-1 block text-xs">{issue.what}</span> : null}
                <FixedCostFromNote line={line} />
              </th>
              <td className="px-3 py-3">
                <PaceBadge line={line} />
                {today && stake ? (
                  <span className="mt-1 block text-xs tabular-nums text-muted-foreground">
                    {formatWholeMoney(Math.abs(stake))} {stake < 0 ? "short" : "over"}
                  </span>
                ) : null}
                {today && issue?.urgency === "watch" ? <span className="block text-xs text-muted-foreground">Watch this week</span> : null}
              </td>
              <td className="px-3 py-3">
                <PacingBullet line={line} width={160} />
                <span className="text-xs tabular-nums">
                  {line.spend > 0 || line.verificationOnly ? `${Math.round(line.linePct)}% of expected` : "Nothing delivered"}
                  {today ? <span className="text-muted-foreground">{` · ${daysLeft} days left`}</span> : null}
                </span>
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {line.verificationOnly ? "Counts only" : `${formatWholeMoney(line.spend)} of ${formatWholeMoney(line.budget)}`}
              </td>
              <td className="px-3 py-3">
                <KpiChips kpis={kpiChipsForLine(line)} />
              </td>
              {today ? (
                <td className="px-3 py-3">{todo?.(row)}</td>
              ) : (
                <>
                  <td className="px-3 py-3 text-right">
                    {line.recentDaily?.length ? <RecentDailySparkline line={line} /> : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {variant === "campaign" ? (
                      <Link href={href} className="inline-flex items-center gap-0.5 whitespace-nowrap text-sm font-medium text-primary underline-offset-4 hover:underline">
                        Open line
                        <ChevronRight aria-hidden className="h-3 w-3" />
                      </Link>
                    ) : (
                      daysLeft
                    )}
                  </td>
                </>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
