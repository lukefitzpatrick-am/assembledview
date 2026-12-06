"use client"

import { Copy, FileSpreadsheet, ImageDown, RefreshCw } from "lucide-react"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { getMediaBadgeStyle } from "@/lib/charts/registry"
import { ProgressCard } from "./shared/ProgressCard"
import { KpiBand } from "./shared/KpiBand"
import { LineItemBlock } from "./shared/LineItemBlock"
import { DeliveryDailyChart } from "./common/DeliveryDailyChart"
import { channelMediaRegistryKey } from "./channels/channelMediaTypeColour"
import { getChannelIcon } from "./channels/getChannelIcon"
import type { ChannelSectionData } from "./channels/types"
import {
  shouldShowChannelAggregate,
  shouldShowChannelSectionSummary,
} from "./shouldShowChannelAggregate"

function formatLastSynced(d: Date | null): string {
  if (!d) return "Not yet synced"
  return new Intl.DateTimeFormat("en-AU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d)
}

function formatDateRange(startISO: string, endISO: string): string {
  const fmt = (iso: string) => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime())
      ? iso
      : new Intl.DateTimeFormat("en-AU", { day: "2-digit", month: "short", year: "numeric" }).format(d)
  }
  return `${fmt(startISO)} - ${fmt(endISO)}`
}

export interface ChannelSectionProps {
  data: ChannelSectionData
  /** MBA number for the delivery chart PNG and CSV file name. */
  mbaNumber?: string
  /** When true, the accordion item is open by default. */
  defaultOpen?: boolean
  onRefresh?: () => void
}

export {
  shouldShowChannelAggregate,
  shouldShowChannelSectionSummary,
} from "./shouldShowChannelAggregate"

export function ChannelSection({ data, mbaNumber, defaultOpen = false, onRefresh }: ChannelSectionProps) {
  const Icon = getChannelIcon(data.key)
  const accordionDefault = defaultOpen ? [data.key] : []
  const badge = getMediaBadgeStyle(channelMediaRegistryKey(data.key))
  // Adapters still compute `aggregate` on ChannelSectionData; this only gates render.
  const showAggregate = shouldShowChannelAggregate(data.key, data.lineItems.length)
  const showSummary = shouldShowChannelSectionSummary(data.key, data.lineItems.length)
  const flatSingleLine =
    !showSummary && data.lineItems.length === 1 ? data.lineItems[0] : null
  const exportName = mbaNumber ? { mba: mbaNumber, channel: data.key } : undefined

  const actionButtons = (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Refresh"
        onClick={onRefresh}
        disabled={!onRefresh}
        title={onRefresh ? "Refresh channel delivery" : "Refresh is not available for this channel yet"}
      >
        <RefreshCw className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Export image"
        disabled
        title="Image export is not wired yet"
      >
        <ImageDown className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Export CSV"
        disabled
        title="CSV export is not wired yet"
      >
        <FileSpreadsheet className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Copy link"
        disabled
        title="Copy link is not wired yet"
      >
        <Copy className="h-4 w-4" />
      </Button>
    </div>
  )

  return (
    <Accordion type="multiple" defaultValue={accordionDefault} className="w-full">
      <AccordionItem value={data.key} className="overflow-hidden rounded-2xl border border-border/60 bg-card">
        <AccordionTrigger className="px-4 py-3 hover:no-underline">
          <div className="flex w-full items-center gap-3">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
              style={{
                backgroundColor: badge.backgroundColor,
                borderColor: badge.borderColor,
                color: badge.color,
              }}
              aria-hidden
            >
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1 text-left">
              <p className="text-sm font-semibold text-foreground">{data.title}</p>
              <p className="text-xs text-muted-foreground">
                {formatDateRange(data.dateRange.startISO, data.dateRange.endISO)}
              </p>
            </div>
            <div className="hidden flex-wrap items-center gap-1 sm:flex">
              {data.connections.map((c) => (
                <Badge
                  key={c.label}
                  variant="secondary"
                  className="rounded-full px-2 py-0.5 text-[10px]"
                >
                  {c.label}
                </Badge>
              ))}
              <Badge variant="outline" className="rounded-full px-2 py-0.5 text-[10px]">
                Last synced {formatLastSynced(data.lastSyncedAt)}
              </Badge>
            </div>
          </div>
        </AccordionTrigger>
        <AccordionContent className="space-y-4 p-4 pt-0">
          {/* Actions always render; chips only with the aggregate roll-up. */}
          <div
            className={
              showSummary
                ? "flex flex-wrap items-center justify-between gap-3 border-t border-border/40 pt-4"
                : "flex flex-wrap items-center justify-end gap-3 border-t border-border/40 pt-4"
            }
          >
            {showSummary ? (
              <div className="flex flex-wrap gap-2">
                {data.aggregate.summaryChips.map((c) => (
                  <div
                    key={c.label}
                    className="rounded-lg bg-muted/40 px-3 py-1.5"
                  >
                    <p className="text-[11px] text-muted-foreground">{c.label}</p>
                    <p className="num text-sm font-semibold">{c.value}</p>
                    {c.caption ? (
                      <p className="text-[10px] text-muted-foreground">{c.caption}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
            {actionButtons}
          </div>

          {showAggregate ? (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                {data.aggregate.progressCards.map((card, index) => (
                  <ProgressCard key={index} {...card} />
                ))}
              </div>

              <KpiBand {...data.aggregate.kpiBand} />
            </>
          ) : null}

          {showSummary ? (
            <DeliveryDailyChart
              daily={data.aggregate.chart.daily}
              series={data.aggregate.chart.series}
              asAtDate={data.aggregate.chart.asAtDate}
              brandColour={data.aggregate.chart.brandColour}
              startsOn={data.aggregate.chart.startsOn ?? data.dateRange.startISO}
              exportName={exportName}
              title="Daily delivery"
              subtitle={data.aggregate.chart.series.map((s) => s.label).join(" + ")}
            />
          ) : null}

          {flatSingleLine ? (
            <div className="overflow-hidden rounded-xl border border-border/40 bg-card p-3">
              <LineItemBlock
                {...flatSingleLine.block}
                lineItemId={flatSingleLine.id}
                startsOn={data.dateRange.startISO}
                exportName={exportName}
              />
            </div>
          ) : data.lineItems.length > 0 ? (
            <div className="space-y-2 pt-2">
              <p className="text-xs font-medium text-muted-foreground">
                Line items ({data.lineItems.length})
              </p>
              <Accordion type="multiple" className="space-y-2">
                {data.lineItems.map((li) => (
                  <AccordionItem
                    key={li.id}
                    value={li.id}
                    className="overflow-hidden rounded-xl border border-border/40 bg-card"
                  >
                    <AccordionTrigger className="px-3 py-2 hover:no-underline">
                      <span className="text-sm font-medium">{li.block.name}</span>
                    </AccordionTrigger>
                    <AccordionContent className="border-t border-border/40 p-3">
                      <LineItemBlock
                        {...li.block}
                        lineItemId={li.id}
                        startsOn={data.dateRange.startISO}
                        exportName={exportName}
                      />
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </div>
          ) : null}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
