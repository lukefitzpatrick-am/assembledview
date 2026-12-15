"use client"

import { useMemo } from "react"
import {
  BaseChartCard,
  HorizontalBarChart,
  StackedBarChart,
} from "@/components/charts/system"
import type { PublisherDashboardData } from "@/lib/types/publisher"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Panel, PanelContent, PanelDescription, PanelHeader, PanelTitle } from "@/components/layout/Panel"
import { TableWithExport } from "@/components/ui/table-with-export"
import { EmptyState } from "@/components/ui/states"
import { BRAND_SERIES } from "@/lib/design/mediaFamilies"
import { getMediaLabel } from "@/lib/charts/registry"
import { channelColorFor } from "@/lib/chart-theme"
import { normalizeCampaignMediaTypeKey } from "@/lib/publisher/mediaTypeBadges"
import { MEDIA_TYPE_SLUG_TO_DASHBOARD_LABEL } from "@/lib/publisher/scheduleLabels"
import { MediaChannelTag, mediaChannelTagRowClassName } from "@/components/dashboard/MediaChannelTag"

interface PublisherChartsProps {
  analytics: PublisherDashboardData
  publisherId: number
  publisherName: string
}

type CampaignCsvRow = {
  client_name: string
  campaign_name: string
  mba_number: string
  start_date: string
  end_date: string
  fixed_cost_media: string
  targeting_details: string
  publisher_spend_fy_aud: number
  media_types: string
}

/** Campaigns this financial year, with the CSV download. */
export function PublisherCampaignsTable({ analytics, publisherId }: Omit<PublisherChartsProps, "publisherName">) {
  const totalsSpend = analytics.campaigns.reduce((s, c) => s + c.publisherSpendFy, 0)

  const csvData: CampaignCsvRow[] = useMemo(() => {
    const rows: CampaignCsvRow[] = analytics.campaigns.map((row) => ({
      client_name: row.clientName,
      campaign_name: row.campaignName,
      mba_number: row.mbaNumber,
      start_date: row.startDate,
      end_date: row.endDate,
      fixed_cost_media: row.fixedCostMedia,
      targeting_details: row.targetingDetails,
      publisher_spend_fy_aud: row.publisherSpendFy,
      media_types: row.mediaTypes.join("; "),
    }))
    if (rows.length > 0) {
      rows.push({
        client_name: "Totals",
        campaign_name: "",
        mba_number: "",
        start_date: "",
        end_date: "",
        fixed_cost_media: "",
        targeting_details: "",
        publisher_spend_fy_aud: totalsSpend,
        media_types: "",
      })
    }
    return rows
  }, [analytics.campaigns, totalsSpend])

  const csvHeaders: Record<keyof CampaignCsvRow, string> = {
    client_name: "Client",
    campaign_name: "Campaign",
    mba_number: "MBA",
    start_date: "Start",
    end_date: "End",
    fixed_cost_media: "Fixed cost media",
    targeting_details: "Targeting details",
    publisher_spend_fy_aud: "Publisher spend FY (AUD)",
    media_types: "Media types",
  }

  return (
    <Panel className="overflow-hidden border-border/40 bg-card">
      <PanelHeader className="border-b border-border/40 pb-4">
        <PanelTitle>Campaigns (current financial year)</PanelTitle>
        <PanelDescription>
          Booked, approved, or completed plans where delivery line items match this publisher. Fixed cost and
          targeting come from those line items in the delivery schedule.
        </PanelDescription>
      </PanelHeader>
      <PanelContent className="overflow-x-auto">
        <TableWithExport
          data={csvData}
          filename={`publisher-${publisherId}-campaigns-fy.csv`}
          headers={csvHeaders}
          exportButtonText="Export CSV"
        >
          <Table>
            <TableHeader className="bg-muted/30">
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead>MBA</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>End</TableHead>
                <TableHead>Fixed cost media</TableHead>
                <TableHead>Targeting details</TableHead>
                <TableHead className="text-right">Publisher spend (FY)</TableHead>
                <TableHead>Media types</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="[&_tr:nth-child(even)]:bg-muted/5">
              {analytics.campaigns.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center text-muted-foreground py-10">
                    No matching campaigns in the current financial year.
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {analytics.campaigns.map((row) => (
                    <TableRow key={row.mbaNumber}>
                      <TableCell>{row.clientName}</TableCell>
                      <TableCell>{row.campaignName}</TableCell>
                      <TableCell>{row.mbaNumber}</TableCell>
                      <TableCell>{row.startDate}</TableCell>
                      <TableCell>{row.endDate}</TableCell>
                      <TableCell>{row.fixedCostMedia}</TableCell>
                      <TableCell className="max-w-[240px] whitespace-normal text-sm text-muted-foreground">
                        {row.targetingDetails || "—"}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        ${row.publisherSpendFy.toLocaleString("en-AU", { maximumFractionDigits: 0 })}
                      </TableCell>
                      <TableCell>
                        <div className={mediaChannelTagRowClassName}>
                          {row.mediaTypes.map((t) => {
                            const slug = normalizeCampaignMediaTypeKey(t)
                            const label = MEDIA_TYPE_SLUG_TO_DASHBOARD_LABEL[slug] ?? t
                            return <MediaChannelTag key={`${row.mbaNumber}-${t}`} label={label} />
                          })}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="border-t-2 border-border bg-muted/30 font-semibold">
                    <TableCell colSpan={5}>Totals</TableCell>
                    <TableCell>—</TableCell>
                    <TableCell>—</TableCell>
                    <TableCell className="text-right">
                      ${totalsSpend.toLocaleString("en-AU", { maximumFractionDigits: 0 })}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </>
              )}
            </TableBody>
          </Table>
        </TableWithExport>
      </PanelContent>
    </Panel>
  )
}

/**
 * Spend for the Overview tab: by month (stacked by media type), by client and
 * the publisher's share of our spend in each media type. Ranked bars, no donuts (Q639).
 */
export function PublisherSpendCharts({ analytics, publisherName }: Omit<PublisherChartsProps, "publisherId">) {
  const stackedData = useMemo(
    () =>
      analytics.monthlySpend.map((month) => {
        const row: Record<string, string | number> = { month: month.month }
        for (const { mediaType, amount } of month.data) {
          row[mediaType] = amount
        }
        return row
      }),
    [analytics.monthlySpend],
  )

  const series = useMemo(() => {
    const keys = new Set<string>()
    for (const row of stackedData) {
      for (const k of Object.keys(row)) {
        if (k !== "month") keys.add(k)
      }
    }
    return Array.from(keys)
      .sort()
      .map((key, i) => ({
        key,
        label: getMediaLabel(key),
        color: channelColorFor(key, i),
      }))
  }, [stackedData])

  const totalPositiveStacked = useMemo(
    () =>
      stackedData.reduce(
        (sum, row) =>
          sum +
          Object.entries(row).reduce((s, [k, v]) => (k === "month" ? s : s + Math.max(0, Number(v) || 0)), 0),
        0,
      ),
    [stackedData],
  )

  const clientBars = useMemo(
    () =>
      [...analytics.spendByClient]
        .filter((c) => c.amount > 0)
        .sort((a, b) => b.amount - a.amount)
        .map((c) => ({ client: c.clientName, spend: c.amount })),
    [analytics.spendByClient],
  )

  const shareBars = useMemo(
    () =>
      [...analytics.shareByMediaType]
        .sort((a, b) => b.sharePercent - a.sharePercent)
        .map((entry) => ({
          mediaType: MEDIA_TYPE_SLUG_TO_DASHBOARD_LABEL[entry.mediaType] ?? getMediaLabel(entry.mediaType),
          share: entry.sharePercent / 100,
          publisherSpend: entry.thisPublisherSpend,
          allPublishersSpend: entry.totalMarketSpend,
        })),
    [analytics.shareByMediaType],
  )

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="lg:col-span-2">
        <BaseChartCard
          title="Monthly spend by media type"
          subtitle="Australian financial year, this publisher only"
          className="h-full border-border/40 bg-card shadow-sm"
          exportPage="publishers"
          exportSeries={{
            data: stackedData,
            xKey: "month",
            seriesKeys: series.map((s) => s.key),
          }}
        >
          {stackedData.length === 0 || totalPositiveStacked <= 0 ? (
            <EmptyState
              className="min-h-[240px] border-0 bg-transparent"
              title="No monthly spend data for this period"
              message={null}
            />
          ) : (
            <StackedBarChart
              data={stackedData}
              xKey="month"
              series={series}
              valueFormat="dollars"
              className="min-h-[280px] w-full"
            />
          )}
        </BaseChartCard>
      </div>
      <BaseChartCard
        title="Spend by client"
        subtitle="This financial year, largest first"
        className="h-full border-border/40 bg-card shadow-sm"
        exportPage="publishers"
        exportSeries={{ data: clientBars, xKey: "client", seriesKeys: ["spend"] }}
      >
        {clientBars.length === 0 ? (
          <EmptyState className="min-h-[200px] border-0 bg-transparent" title="No spend this financial year" message={null} />
        ) : (
          <HorizontalBarChart
            data={clientBars}
            xKey="client"
            series={[{ key: "spend", label: "Spend", color: BRAND_SERIES[0] }]}
            valueFormat="dollars"
            yAxisWidth={160}
            plotHeight={Math.max(160, clientBars.length * 32)}
            className="w-full"
          />
        )}
      </BaseChartCard>
      <BaseChartCard
        title="Share of our spend in each media type"
        subtitle={`How much of everything we booked in each media type went to ${publisherName} this financial year`}
        className="h-full border-border/40 bg-card shadow-sm"
        exportPage="publishers"
        exportSeries={{ data: shareBars, xKey: "mediaType", seriesKeys: ["share", "publisherSpend", "allPublishersSpend"] }}
      >
        {shareBars.length === 0 ? (
          <EmptyState className="min-h-[200px] border-0 bg-transparent" title="No media booked this financial year" message={null} />
        ) : (
          <HorizontalBarChart
            data={shareBars}
            xKey="mediaType"
            series={[{ key: "share", label: "Share", color: BRAND_SERIES[1] }]}
            valueFormat="percent"
            yAxisWidth={160}
            plotHeight={Math.max(160, shareBars.length * 32)}
            className="w-full"
          />
        )}
      </BaseChartCard>
    </div>
  )
}
