"use client"

import { Fragment, useId, useState } from "react"
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { getMediaBadgeStyle } from "@/lib/charts/registry"
import { cardPct, cardsPace, plannedFromCards } from "@/lib/delivery/clientPace"
import { formatMoneyCompact } from "@/lib/format/money"
import { cn } from "@/lib/utils"
import { BAND_TEXT, BulletBar, PaceBandBadge, SpendSourceNote } from "./shared/PaceBandBadge"
import { ChipsRow, NumbersRow } from "./shared/NumbersRow"
import { LineItemBlock } from "./shared/LineItemBlock"
import { ChannelDailyChart } from "./common/ChannelDailyChart"
import { channelMediaRegistryKey } from "./channels/channelMediaTypeColour"
import { getChannelIcon } from "./channels/getChannelIcon"
import type { ChannelSectionData } from "./channels/types"
import {
  shouldShowChannelAggregate,
  shouldShowChannelSectionSummary,
} from "./shouldShowChannelAggregate"

function formatLastSynced(d: Date | null): string {
  if (!d) return "not yet synced"
  return `updated ${new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(d)}`
}

function formatDateRange(startISO: string, endISO: string): string {
  const fmt = (iso: string) => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime())
      ? iso
      : new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric" }).format(d)
  }
  return `${fmt(startISO)} to ${fmt(endISO)}`
}

export interface ChannelSectionProps {
  data: ChannelSectionData
  /** MBA number for the delivery chart PNG and CSV file name. */
  mbaNumber?: string
  /** When true, the panel is open by default. */
  defaultOpen?: boolean
  onRefresh?: () => void
}

export {
  shouldShowChannelAggregate,
  shouldShowChannelSectionSummary,
} from "./shouldShowChannelAggregate"

type LineRow = ChannelSectionData["lineItems"][number]

function LineItemsTable({
  data,
  partnerFile,
  exportName,
}: {
  data: ChannelSectionData
  partnerFile: boolean
  exportName?: { mba: string; channel: string }
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-foreground">Line items ({data.lineItems.length})</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-2 py-2 text-left font-medium">Line item</th>
              <th scope="col" className="px-2 py-2 text-left font-medium">Status</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Spend to date</th>
              <th scope="col" className="px-2 py-2 text-left font-medium">Against plan</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">Delivery</th>
              <th scope="col" className="w-8 px-2 py-2"><span className="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            {data.lineItems.map((li: LineRow) => {
              const cards = li.block.progressCards
              const pace = cardsPace(cards, { partnerFile })
              // Direct digital with no spend has delivery cards only: no spend figure, never impressions as dollars.
              const spend = pace.spendIndex < 0 ? undefined : cards[pace.spendIndex]
              const deliverable = cards.find((_, index) => index !== pace.spendIndex)
              const spendPct = cardPct(spend)
              const deliveryPct = cardPct(deliverable)
              const isOpen = open.has(li.id)
              return (
                <Fragment key={li.id}>
                  <tr className="border-t border-border" data-line-row={li.id}>
                    <th scope="row" className="max-w-[320px] px-2 py-2.5 text-left font-medium">
                      <span className="block truncate" title={li.block.fullName ?? li.block.name}>
                        {li.block.name}
                      </span>
                    </th>
                    <td className="px-2 py-2.5">
                      {pace.pct == null ? null : <PaceBandBadge band={pace.band} />}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      {pace.source === "not-reported" ? (
                        <SpendSourceNote source="not-reported" />
                      ) : !spend ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span className="whitespace-nowrap">
                          <span className="font-semibold">{spend.value}</span>
                          {typeof spend.expected === "number" ? (
                            <span className="text-muted-foreground"> of {formatMoneyCompact(spend.expected)}</span>
                          ) : null}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2.5">
                      {pace.source === "not-reported" || !spend ? null : (
                        <BulletBar
                          delivered={spendPct == null ? null : ((spend.expected ?? 0) * spendPct) / 100}
                          expected={spend.expected ?? 0}
                          planned={spend.plannedTotal ?? spend.expected ?? 0}
                          colour={data.mediaTypeColour}
                          label={`${li.block.name}: spend ${spendPct == null ? "no expected figure" : `${Math.round(spendPct)}% of expected`}.`}
                        />
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums">
                      <span className="whitespace-nowrap">
                        {deliverable?.value ?? ""}{" "}
                        <span className={cn(deliverable && cards[pace.statusIndex] === deliverable ? BAND_TEXT[pace.band] : "text-muted-foreground")}>
                          {deliveryPct == null ? "" : `${Math.round(deliveryPct)}%`}
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? "Hide" : "Show"} details for ${li.block.name}`}
                        onClick={() => toggle(li.id)}
                      >
                        <ChevronRight aria-hidden className={cn("h-4 w-4 transition-transform", isOpen && "rotate-90")} />
                      </Button>
                    </td>
                  </tr>
                  {isOpen ? (
                    <tr className="bg-muted/30">
                      <td colSpan={6} className="px-2 py-3">
                        <LineItemBlock
                          {...li.block}
                          lineItemId={li.id}
                          startsOn={data.dateRange.startISO}
                          exportName={exportName}
                          colour={data.mediaTypeColour}
                          partnerFile={partnerFile}
                          showName={false}
                          flight={data.dateRange}
                        />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/**
 * Q481 option 1: one flat panel per channel. Header, one row of numbers,
 * the daily chart, then line items as table rows. No card inside a card.
 */
export function ChannelSection({ data, mbaNumber, defaultOpen = false, onRefresh }: ChannelSectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  const bodyId = useId()
  const Icon = getChannelIcon(data.key)
  const badge = getMediaBadgeStyle(channelMediaRegistryKey(data.key))
  const showAggregate = shouldShowChannelAggregate(data.key, data.lineItems.length)
  const showSummary = shouldShowChannelSectionSummary(data.key, data.lineItems.length)
  const flatSingleLine = !showSummary && data.lineItems.length === 1 ? data.lineItems[0] : null
  const exportName = mbaNumber ? { mba: mbaNumber, channel: data.key } : undefined
  const partnerFile = data.connections.some((c) => c.tone === "partner-file")
  const headerCards = flatSingleLine ? flatSingleLine.block.progressCards : data.aggregate.progressCards
  const pace = cardsPace(headerCards, { partnerFile })
  const sources = data.connections.map((c) => c.label).join(", ")
  const planned = plannedFromCards(data.aggregate.progressCards)

  return (
    <section
      className="overflow-hidden rounded-2xl border border-border bg-card"
      aria-label={data.title}
      data-channel-key={data.key}
    >
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => setOpen((value) => !value)}
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: badge.backgroundColor, color: badge.color }}
            aria-hidden
          >
            <Icon className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">{data.title}</span>
            <span className="block text-xs text-muted-foreground">
              {formatDateRange(data.dateRange.startISO, data.dateRange.endISO)}
            </span>
          </span>
        </button>
        <div className="flex items-center gap-2">
          {pace.pct == null ? null : <PaceBandBadge band={pace.band} />}
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {sources ? `${sources}, ` : ""}
            {formatLastSynced(data.lastSyncedAt)}
          </span>
          {onRefresh ? (
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Refresh" title="Refresh channel delivery" onClick={onRefresh}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {/* One keyboard toggle (the title button); the chevron is a mouse target only. */}
          <span aria-hidden className="flex h-7 w-7 cursor-pointer items-center justify-center" onClick={() => setOpen((value) => !value)}>
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </span>
        </div>
      </div>

      {open ? (
        <div id={bodyId} className="space-y-5 px-4 pb-4">
          {showAggregate ? (
            <NumbersRow
              cards={data.aggregate.progressCards}
              tiles={data.aggregate.kpiBand.tiles}
              colour={data.mediaTypeColour}
              partnerFile={partnerFile}
            />
          ) : showSummary ? (
            <ChipsRow chips={data.aggregate.summaryChips} />
          ) : null}

          {showSummary ? (
            <ChannelDailyChart
              daily={data.aggregate.chart.daily}
              colour={data.mediaTypeColour}
              startISO={data.dateRange.startISO}
              endISO={data.dateRange.endISO}
              // Mixed units across programmatic lines have no one planned deliverable.
              planned={showAggregate ? planned : { spend: planned.spend }}
              asAtDate={data.aggregate.chart.asAtDate}
              startsOn={data.aggregate.chart.startsOn ?? data.dateRange.startISO}
              exportName={exportName}
              lineSeries={data.aggregate.chart.series.find((s) => s.yAxis === "right")}
            />
          ) : null}

          {flatSingleLine ? (
            <LineItemBlock
              {...flatSingleLine.block}
              lineItemId={flatSingleLine.id}
              startsOn={data.dateRange.startISO}
              exportName={exportName}
              colour={data.mediaTypeColour}
              partnerFile={partnerFile}
              flight={data.dateRange}
            />
          ) : data.lineItems.length > 0 ? (
            <LineItemsTable data={data} partnerFile={partnerFile} exportName={exportName} />
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
