"use client"

import { useEffect, useMemo, useState } from "react"

import { BaseChartCard, ComboChart, LineChart, StackedBarChart } from "@/components/charts/system"
import { MEDIA_TYPE_COLOUR } from "@/lib/design/mediaFamilies"
import {
  channelSpendByMonth,
  channelTable,
  HUB_CHANNELS,
  resultsChartRows,
  whatMoved,
  type HubChannel,
  type MediaResultsResponse,
} from "@/lib/clients/mediaResults"
import { formatMoney, formatMoneyCompact } from "@/lib/format/money"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { formatCivilDate } from "@/lib/dates/civil"
import { round2 } from "@/lib/money"

/** One colour per channel from the media type palette (amber and coral stay status only). */
const CHANNEL_COLOUR: Record<HubChannel, string> = {
  Search: MEDIA_TYPE_COLOUR.search,
  Social: MEDIA_TYPE_COLOUR.socialmedia,
  Programmatic: MEDIA_TYPE_COLOUR.progdisplay,
  "Direct digital": MEDIA_TYPE_COLOUR.digivideo,
  "Other media": MEDIA_TYPE_COLOUR.radio,
}

const monthShort = (month: string) => formatCivilDate(month, { month: "short", year: "2-digit" })
const monthLong = (month: string) => formatCivilDate(month, { month: "long" })
const whole = (n: number) => Math.round(n).toLocaleString("en-AU")

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; data: MediaResultsResponse }

/**
 * Media and results (Q370-Q373, Luke 14 Dec 2026): spend by channel from the
 * hub's plan spend, results against target from Web & search, the channel
 * table matched by GA4 source and medium, and rule-written What moved.
 */
export function HubMediaResults({
  slug,
  monthlySpend,
  rangeStartISO,
  rangeEndISO,
}: {
  slug: string
  monthlySpend: ReadonlyArray<{ data: ReadonlyArray<{ mediaType: string; amount: number }> }>
  rangeStartISO: string
  rangeEndISO: string
}) {
  const [load, setLoad] = useState<Load>({ status: "loading" })
  useEffect(() => {
    let cancelled = false
    setLoad({ status: "loading" })
    const query = new URLSearchParams({ from: rangeStartISO, to: rangeEndISO })
    fetch(`/api/dashboard/${encodeURIComponent(slug)}/media-results?${query}`, { credentials: "include" })
      .then(async (res) => {
        if (cancelled) return
        if (!res.ok) return setLoad({ status: "error" })
        const data = (await res.json()) as MediaResultsResponse
        if (!cancelled) setLoad({ status: "ready", data })
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: "error" })
      })
    return () => {
      cancelled = true
    }
  }, [slug, rangeStartISO, rangeEndISO])

  const today = getMelbourneTodayISO()
  const thisMonth = `${today.slice(0, 7)}-01`
  /** Months of the range up to this month: no empty future bars. */
  const spend = useMemo(
    () => channelSpendByMonth(monthlySpend, rangeStartISO, rangeEndISO).filter((row) => row.month <= thisMonth),
    [monthlySpend, rangeEndISO, rangeStartISO, thisMonth],
  )
  const data = load.status === "ready" ? load.data : null
  const results = data?.results ?? null
  const chart = useMemo(() => resultsChartRows(spend, results), [spend, results])
  /** "Result" for any KPI (a KPI can be calls or clicks, not only leads); "session" for the fallback. */
  const unit = results?.kind === "kpi" ? "result" : "session"
  const resultLabel = results?.label ?? "Leads"

  const spendData = spend.map((row) => ({ ...row, label: monthShort(row.month) }))
  const usedChannels = HUB_CHANNELS.filter((channel) => spend.some((row) => row[channel] > 0))
  /** A missing value is left out (a gap on the chart, a blank CSV cell), never drawn as 0. */
  const resultsData = chart.map((row) => {
    const out: Record<string, string | number> = { label: monthShort(row.month) }
    if (row.actual != null) out.actual = row.actual
    if (row.target != null) out.target = row.target
    if (row.costPer != null) out.costPer = row.costPer
    return out
  })
  const hasTargets = chart.some((row) => row.target != null)
  const hasActuals = chart.some((row) => row.actual != null)

  const tableMonth = spend.at(-1)?.month ?? thisMonth
  const table = data ? channelTable(spend.at(-1), data.ga4.rows, tableMonth) : []
  /** Last full month: the month before this one, or the range's last month when the range is in the past. */
  const lastFull = [...spend].reverse().find((row) => row.month < thisMonth)?.month
  const notes =
    data && lastFull
      ? whatMoved({
          month: lastFull,
          spend,
          chart,
          resultLabel,
          unit,
          traffic: data.ga4.rows,
          formatMoney: (n) => formatMoney(n, { decimals: 0 }),
          monthName: monthLong,
        })
      : []

  return (
    <section className="space-y-4 rounded-card border border-border bg-card p-4" aria-labelledby="hub-media-results">
      <div>
        <h2 id="hub-media-results" className="text-base font-semibold text-foreground">Media and results</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Planned media and what the website got, month by month. Media is the monthly schedule of published plans, ex GST, not delivered
          spend, so cost per result is on plan.{" "}
          {results?.kind === "kpi"
            ? `Results are the Web & search KPI "${results.label}".`
            : "With no Web & search KPI target set, results show GA4 sessions."}
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <BaseChartCard
          title="Planned media by channel"
          exportPage={`client-${slug}`}
          exportSeries={{ data: spendData, xKey: "label", seriesKeys: usedChannels }}
        >
          {usedChannels.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No planned media in this range.</p>
          ) : (
            <StackedBarChart
              data={spendData}
              xKey="label"
              series={usedChannels.map((channel) => ({ key: channel, label: channel, color: CHANNEL_COLOUR[channel] }))}
              valueFormat="dollars"
              plotHeight={240}
              yAxisWidth={64}
            />
          )}
        </BaseChartCard>

        <BaseChartCard
          title={hasTargets ? `${resultLabel} against monthly target` : resultLabel}
          exportPage={`client-${slug}`}
          exportSeries={{ data: resultsData, xKey: "label", seriesKeys: hasTargets ? ["actual", "target"] : ["actual"] }}
        >
          {load.status === "loading" ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Loading results…</p>
          ) : !results || !hasActuals ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {load.status === "error"
                ? "Results could not be loaded."
                : results
                  ? `No ${results.label.toLowerCase()} recorded in this range.`
                  : "No GA4 property or KPI linked for this client yet."}
            </p>
          ) : (
            <ComboChart
              data={resultsData}
              xKey="label"
              bars={[{ key: "actual", label: resultLabel, color: "var(--av-chart-1)", format: "number" }]}
              lines={hasTargets ? [{ key: "target", label: "Monthly target", color: "hsl(var(--foreground))", format: "number" }] : []}
              sharedAxis
              showLegend={hasTargets}
              yAxisWidth={56}
            />
          )}
        </BaseChartCard>

        <BaseChartCard
          title={`Cost per ${unit}`}
          subtitle={`Planned media over ${resultLabel.toLowerCase()}`}
          exportPage={`client-${slug}`}
          exportSeries={{ data: resultsData, xKey: "label", seriesKeys: ["costPer"] }}
        >
          {chart.some((row) => row.costPer != null) ? (
            <LineChart
              data={resultsData.map(({ label, costPer }): Record<string, string | number> => (costPer == null ? { label } : { label, costPer }))}
              xKey="label"
              series={[{ key: "costPer", label: `Cost per ${unit}` }]}
              valueFormat="dollars"
              yAxisWidth={64}
            />
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">Needs both spend and results in the same month.</p>
          )}
        </BaseChartCard>
      </div>

      {data && table.length > 0 ? (
        <BaseChartCard
          title={`By channel, ${monthLong(tableMonth)}${tableMonth === thisMonth ? " to date" : ""}`}
          subtitle="Matched by GA4 source and medium. Key events are every GA4 key event, last click, as GA4 reports them."
          exportPage={`client-${slug}`}
          exportTitle="By channel"
          exportSeries={{
            rows: table.map((row) => ({
              Channel: row.channel,
              "Planned media": row.spend ?? "",
              Sessions: row.sessions,
              "Key events": row.keyEvents,
              "Cost per key event": row.costPer == null ? "" : round2(row.costPer),
            })),
          }}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="py-2 pr-3 font-semibold">Channel</th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">Planned media</th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">Sessions</th>
                  <th scope="col" className="py-2 pr-3 text-right font-semibold">Key events</th>
                  <th scope="col" className="py-2 text-right font-semibold">Cost per key event</th>
                </tr>
              </thead>
              <tbody>
                {table.map((row) => (
                  <tr key={row.channel} className="border-t border-border">
                    <th scope="row" className="py-2 pr-3 text-left font-medium text-foreground">{row.channel}</th>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.spend == null ? "none" : formatMoneyCompact(row.spend)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{whole(row.sessions)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{whole(row.keyEvents)}</td>
                    <td className="py-2 text-right tabular-nums">{row.costPer == null ? "none" : formatMoney(row.costPer, { decimals: 0 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </BaseChartCard>
      ) : null}

      {notes.length > 0 ? (
        <div className="rounded-card border border-border bg-surface-muted p-4">
          <h3 className="text-sm font-semibold text-foreground">What moved in {monthLong(lastFull!)}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-foreground">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Written by rules from the numbers above.</p>
        </div>
      ) : null}
    </section>
  )
}
