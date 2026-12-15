"use client"

import { useState } from "react"
import { ChevronRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { BAND_TEXT, BulletBar, PaceBandBadge, SpendSourceNote } from "@/components/dashboard/delivery/shared/PaceBandBadge"
import { formatDateShort } from "@/lib/format/date"
import { formatMoneyCompact } from "@/lib/format/money"
import type { ChannelCoverageEntry } from "@/lib/delivery/channelCoverage"
import {
  channelPace,
  glanceChildLabel,
  groupGlanceFamilies,
  pctOfExpected,
  spendRollup,
  worstBand,
  type ChannelPace,
  type GlanceFamilyGroup,
} from "@/lib/delivery/clientPace"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { cn } from "@/lib/utils"

export type ChannelsAtAGlanceProps = {
  entries: ChannelCoverageEntry[]
  className?: string
  todayISO?: string
  /** "to date" (Melbourne yesterday) or "in period" when a date filter narrows the window. */
  periodLabel?: "to date" | "in period"
}

/** A row that has not started, is connecting or has no source shows a plain word, not a pace. */
function waitingWord(entry: ChannelCoverageEntry, todayISO: string): { pill: string; caption?: string } | null {
  const expected = entry.expectedToDate ?? 0
  const notStarted =
    entry.status === "not_started" ||
    (expected === 0 && !(entry.deliveredSpend ?? 0) && entry.startsOn != null && entry.startsOn > todayISO)
  if (notStarted) return { pill: "Not started", ...(entry.startsOn ? { caption: `Starts ${formatDateShort(entry.startsOn)}` } : {}) }
  if (entry.status === "connecting") return { pill: "Connecting", caption: "Awaiting first report" }
  if (entry.status === "no_source" && entry.spendAssumed !== true) return { pill: "No source" }
  return null
}

function formatCount(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—"
  return Math.round(value).toLocaleString("en-AU")
}

function pctText(pct: number | null): string {
  return pct == null ? "—" : `${Math.round(pct)}%`
}

function SpendCell({ entry, pace }: { entry: ChannelCoverageEntry; pace: ChannelPace }) {
  if (pace.source === "not-reported") return <SpendSourceNote source="not-reported" />
  if (entry.deliveredSpend == null || !Number.isFinite(entry.deliveredSpend)) return <span className="text-muted-foreground">—</span>
  return (
    <span className="inline-flex flex-col items-end">
      <span className="whitespace-nowrap">
        <span className="font-semibold text-foreground">{formatMoneyCompact(entry.deliveredSpend)}</span>{" "}
        <span className="text-muted-foreground">of {formatMoneyCompact(entry.expectedToDate ?? 0)}</span>
      </span>
      {pace.source === "estimated" || pace.source === "as-booked" ? <SpendSourceNote source={pace.source} /> : null}
    </span>
  )
}

/** Bar on the figure the status is judged on: spend, or delivery when spend is estimated or not reported. */
function ChannelBullet({ entry, pace }: { entry: ChannelCoverageEntry; pace: ChannelPace }) {
  const onDelivery = pace.basis === "delivery"
  const delivered = onDelivery ? entry.deliveredImpressions : entry.deliveredSpend
  const expected = onDelivery ? (entry.expectedImpressions ?? 0) : (entry.expectedToDate ?? 0)
  const planned = onDelivery ? entry.plannedImpressions : entry.plannedSpend
  const noun = onDelivery ? entry.deliverableLabel.toLowerCase() : "spend"
  return (
    <BulletBar
      delivered={delivered}
      expected={expected}
      planned={planned}
      colour={entry.colour}
      label={`${glanceChildLabel(entry)}: ${noun} ${pctText(pace.pct)} of expected.`}
    />
  )
}

function ChannelRow({
  entry,
  todayISO,
  nested,
  name,
  sub,
}: {
  entry: ChannelCoverageEntry
  todayISO: string
  nested: boolean
  name: string
  sub?: string
}) {
  const waiting = waitingWord(entry, todayISO)
  const pace = channelPace(entry)
  return (
    <tr
      className="border-t border-border"
      data-coverage-key={entry.key}
      data-coverage-status={entry.status}
    >
      <th scope="row" className={cn("px-3 py-2.5 text-left font-normal", nested ? "pl-9" : "font-semibold")}>
        <span className="inline-flex items-center gap-2">
          {nested ? (
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: entry.colour }} aria-hidden />
          ) : null}
          <span className="text-foreground">{name}</span>
          {sub ? <span className="text-xs font-normal text-muted-foreground">{sub}</span> : null}
        </span>
      </th>
      <td className="px-3 py-2.5">
        {waiting ? (
          <Badge variant="secondary" size="sm">
            {waiting.pill}
          </Badge>
        ) : (
          <PaceBandBadge band={pace.band} />
        )}
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums">
        {waiting ? (
          <span className="inline-flex flex-col items-end text-muted-foreground">
            {waiting.caption ?? "—"}
            {entry.spendAssumed ? <SpendSourceNote source="as-booked" /> : null}
          </span>
        ) : (
          <SpendCell entry={entry} pace={pace} />
        )}
      </td>
      <td className="px-3 py-2.5" data-progress={waiting ? undefined : "true"}>
        {waiting ? null : <ChannelBullet entry={entry} pace={pace} />}
      </td>
      <td className="px-3 py-2.5 text-right">
        {waiting ? null : (
          <span className="inline-flex flex-col items-end">
            <span className={cn("text-lg font-semibold tabular-nums", BAND_TEXT[pace.band])}>{pctText(pace.pct)}</span>
            {pace.basis === "delivery" && pace.pct != null ? (
              <span className="text-[11px] text-muted-foreground">
                {formatCount(entry.deliveredImpressions)} {entry.deliverableLabel.toLowerCase()}
              </span>
            ) : null}
          </span>
        )}
      </td>
      <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{formatMoneyCompact(entry.plannedSpend)}</td>
    </tr>
  )
}

function FamilyRows({ group, todayISO }: { group: GlanceFamilyGroup; todayISO: string }) {
  const [open, setOpen] = useState(false)
  if (group.entries.length === 1) {
    const entry = group.entries[0]!
    const child = glanceChildLabel(entry)
    return (
      <tbody>
        <ChannelRow entry={entry} todayISO={todayISO} nested={false} name={group.label} sub={child !== group.label ? child : undefined} />
      </tbody>
    )
  }
  const live = group.entries.filter((entry) => waitingWord(entry, todayISO) == null)
  const worst = worstBand(live.map((entry) => channelPace(entry).band))
  const money = spendRollup(live)
  const pct = pctOfExpected(money.delivered, money.expected)
  const planned = group.entries.reduce((sum, entry) => sum + entry.plannedSpend, 0)
  const showCount = live.length > 1 && worst.band !== "on-track" && worst.band !== "no-data"
  return (
    <tbody>
      <tr className="border-t border-border bg-muted/40" data-glance-family={group.family}>
        <th scope="row" className="px-3 py-2.5 text-left">
          <button
            type="button"
            className="inline-flex items-center gap-1 font-semibold text-foreground"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronRight aria-hidden className={cn("h-4 w-4 transition-transform", open && "rotate-90")} />
            {group.label}
            <span className="text-xs font-normal text-muted-foreground">{group.entries.length} channels</span>
          </button>
        </th>
        <td className="px-3 py-2.5">
          {live.length > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <PaceBandBadge band={worst.band} />
              {showCount ? (
                <span className="text-xs text-muted-foreground">
                  {worst.count} of {live.length}
                </span>
              ) : null}
            </span>
          ) : null}
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums">
          {money.delivered == null ? (
            <span className="text-muted-foreground">—</span>
          ) : (
            <span className="whitespace-nowrap">
              <span className="font-semibold text-foreground">{formatMoneyCompact(money.delivered)}</span>{" "}
              <span className="text-muted-foreground">of {formatMoneyCompact(money.expected)}</span>
            </span>
          )}
        </td>
        <td className="px-3 py-2.5">
          {money.delivered == null ? null : (
            <BulletBar
              delivered={money.delivered}
              expected={money.expected}
              planned={money.planned}
              colour={group.entries[0]?.colour ?? "hsl(var(--foreground))"}
              label={`${group.label}: spend ${pctText(pct)} of expected.`}
            />
          )}
        </td>
        <td className="px-3 py-2.5 text-right text-lg font-semibold tabular-nums text-foreground">
          {money.delivered == null ? null : pctText(pct)}
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">{formatMoneyCompact(planned)}</td>
      </tr>
      {open
        ? group.entries.map((entry) => (
            <ChannelRow key={entry.key} entry={entry} todayISO={todayISO} nested name={glanceChildLabel(entry)} />
          ))
        : null}
    </tbody>
  )
}

export function ChannelsAtAGlance({
  entries,
  className,
  todayISO,
  periodLabel = "to date",
}: ChannelsAtAGlanceProps) {
  if (entries.length === 0) return null
  const today = todayISO ?? getMelbourneTodayISO()
  const groups = groupGlanceFamilies(entries)

  return (
    <section aria-label="Channels at a glance" className={cn("space-y-3", className)}>
      <div>
        <h2 className="text-base font-semibold text-foreground">Channels at a glance</h2>
        <p className="text-sm text-muted-foreground">
          {entries.length} {entries.length === 1 ? "channel" : "channels"}. Delivered vs expected {periodLabel}.
        </p>
      </div>
      <div className="overflow-x-auto rounded-card border border-border bg-card">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">Channel</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Status</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Spend {periodLabel}</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Against plan</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">% of expected</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Planned total</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <FamilyRows key={group.family} group={group} todayISO={today} />
          ))}
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        100% of expected is on track for today. The on track zone is 90 to 110% of expected, ahead is 110 to 115% and over
        pacing is 115% or more. The bar is the planned total and the tick is expected {periodLabel}.
      </p>
    </section>
  )
}
