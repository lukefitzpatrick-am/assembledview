"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { PublisherMark } from "@/components/brand/EntityMark"
import { MediaChannelTag, mediaChannelTagRowClassName } from "@/components/dashboard/MediaChannelTag"
import { CounterTile } from "@/components/layout/CounterTile"
import { HeaderFacts } from "@/components/layout/HeaderFacts"
import { PageHeader } from "@/components/layout/PageHeader"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PublisherMeetingsSection } from "./PublisherMeetingsSection"
import { PublisherIngestSection } from "./PublisherIngestSection"
import { PublisherCampaignsTable, PublisherSpendCharts } from "./PublisherDetailCharts"
import { PublisherDetailsSlideOver } from "./PublisherDetailsSlideOver"
import { PublisherKpiSlideOver } from "./PublisherKpiSlideOver"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { formatDateShort } from "@/lib/format/date"
import { formatMoney, formatMoneyCompact } from "@/lib/format/money"
import { billedByLabel, publisherMediaTypeLabels, publisherTypeLabel } from "@/lib/publisher/labels"
import { normalizePublisherRecord } from "@/lib/publisher/normalizePublisher"
import { publisherApiRecordPath, publisherHubPath } from "@/lib/publisher/publisherHubPath"
import { summarisePublisherCampaigns } from "@/lib/publisher/summary"
import type { Publisher, PublisherDashboardData } from "@/lib/types/publisher"

interface PublisherDetailClientProps {
  initialPublisher: Publisher
  analytics: PublisherDashboardData
}

const TABS = ["overview", "campaigns", "meetings", "ingest", "details"] as const
type PublisherTab = (typeof TABS)[number]

function tabFromUrl(): PublisherTab {
  if (typeof window === "undefined") return "overview"
  const raw = new URLSearchParams(window.location.search).get("tab")
  return TABS.find((t) => t === raw) ?? "overview"
}

/** Publisher page (Q635-639): one shared header, then tabs. Editing stays in the two slide-overs. */
export function PublisherDetailClient({ initialPublisher, analytics }: PublisherDetailClientProps) {
  const router = useRouter()
  const [publisher, setPublisher] = useState(() => normalizePublisherRecord(initialPublisher))
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [kpisOpen, setKpisOpen] = useState(false)
  const [tab, setTab] = useState<PublisherTab>("overview")

  useEffect(() => {
    setPublisher(normalizePublisherRecord(initialPublisher))
  }, [initialPublisher])

  useEffect(() => {
    setTab(tabFromUrl())
  }, [])

  const openTab = (value: string) => {
    const next = TABS.find((t) => t === value) ?? "overview"
    setTab(next)
    const url = new URL(window.location.href)
    if (next === "overview") url.searchParams.delete("tab")
    else url.searchParams.set("tab", next)
    window.history.replaceState(null, "", url)
  }

  const refreshPublisher = useCallback(
    async (updatedFromPut?: Publisher) => {
      const pathSource = updatedFromPut ?? publisher
      // `?pk=` so a publisherid shared by two rows reloads this record, not the other one.
      const r = await fetch(`${publisherApiRecordPath(pathSource)}?pk=${encodeURIComponent(String(pathSource.id))}`)
      if (r.ok) {
        const p = await r.json()
        setPublisher(normalizePublisherRecord(p))
      }
      if (
        updatedFromPut &&
        publisherHubPath(updatedFromPut) !== publisherHubPath(publisher)
      ) {
        router.replace(publisherHubPath(updatedFromPut))
      }
      router.refresh()
    },
    [publisher, router],
  )

  const summary = useMemo(() => summarisePublisherCampaigns(analytics.campaigns, getMelbourneTodayISO()), [analytics.campaigns])
  const mediaTypes = publisherMediaTypeLabels(publisher)
  const name = publisher.publisher_name || "Publisher"

  return (
    <div className="mx-auto w-full max-w-[1800px] space-y-6 px-4 py-6 pb-12 sm:px-6 lg:px-8 lg:py-8 xl:px-12 2xl:px-16">
      <div className="space-y-2">
        <Link href="/publishers" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
          Publishers
        </Link>
        <PageHeader
          title={name}
          punctuate={false}
          leading={<PublisherMark name={name} colour={publisher.publisher_colour} size="lg" />}
          lede={`${formatMoney(summary.bookedFy, { decimals: 0 })} booked this financial year across ${summary.clients} ${summary.clients === 1 ? "client" : "clients"}. ${summary.live} ${summary.live === 1 ? "campaign" : "campaigns"} live now.`}
          meta={
            // Q715 option 3, Q719: the toolbar under the name, Edit details first.
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Publisher actions">
              <Button type="button" size="sm" onClick={() => setDetailsOpen(true)}>
                Edit details
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setKpisOpen(true)}>
                KPIs and targets
              </Button>
            </div>
          }
          actions={
            <HeaderFacts
              label="Publisher facts"
              rows={[
                { label: "Publisher ID", value: <span className="font-mono">{publisher.publisherid}</span> },
                { label: "Type", value: publisherTypeLabel(publisher.publishertype) },
                { label: "Billed by", value: billedByLabel(publisher.billingagency).replace(/^Billed by /, "") },
                { label: "Finance code", value: publisher.financecode || null },
                {
                  label: "Invoices",
                  value: (
                    <Link href="/finance/costs/invoices" className="text-sm font-medium underline underline-offset-4">
                      Open in Pay
                    </Link>
                  ),
                },
              ]}
            />
          }
        />
      </div>

      <Tabs value={tab} onValueChange={openTab}>
        <TabsList aria-label="Publisher sections">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="campaigns">Campaigns ({analytics.campaigns.length})</TabsTrigger>
          <TabsTrigger value="meetings">Meetings</TabsTrigger>
          <TabsTrigger value="ingest">Schedules and ingest</TabsTrigger>
          <TabsTrigger value="details">Details and KPIs</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-6 space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <CounterTile label="Booked this FY" count={formatMoneyCompact(summary.bookedFy)} detail="ex GST, published plans" onClick={() => openTab("campaigns")} srHint="opens the Campaigns tab" />
            <CounterTile label="Clients" count={summary.clients} detail={analytics.spendByClient[0]?.clientName ? `${analytics.spendByClient[0].clientName} the largest` : "none this FY"} onClick={() => openTab("campaigns")} srHint="opens the Campaigns tab" />
            <CounterTile label="Live campaigns" count={summary.live} detail="running today" onClick={() => openTab("campaigns")} srHint="opens the Campaigns tab" />
            <CounterTile
              label="Next start"
              count={summary.next ? formatDateShort(summary.next.startDate) : "None"}
              detail={summary.next ? [summary.next.campaignName, summary.next.clientName].filter(Boolean).join(", ") : "nothing booked ahead"}
              onClick={() => openTab("campaigns")}
              srHint="opens the Campaigns tab"
            />
          </div>
          <PublisherSpendCharts analytics={analytics} publisherName={name} />
        </TabsContent>

        <TabsContent value="campaigns" className="mt-6">
          <PublisherCampaignsTable analytics={analytics} publisherId={publisher.id} />
        </TabsContent>

        <TabsContent value="meetings" className="mt-6">
          <PublisherMeetingsSection publisher={publisher} />
        </TabsContent>

        <TabsContent value="ingest" className="mt-6">
          <PublisherIngestSection publisher={publisher} />
        </TabsContent>

        <TabsContent value="details" className="mt-6">
          <section className="space-y-4 rounded-card border border-border bg-card p-4" aria-label="Details and KPIs">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[12rem_1fr]">
              <dt className="text-muted-foreground">Publisher ID</dt>
              <dd className="font-mono">{publisher.publisherid}</dd>
              <dt className="text-muted-foreground">Type</dt>
              <dd>{publisherTypeLabel(publisher.publishertype)}</dd>
              <dt className="text-muted-foreground">Billed by</dt>
              <dd>{billedByLabel(publisher.billingagency).replace(/^Billed by /, "")}</dd>
              <dt className="text-muted-foreground">Finance code</dt>
              <dd>{publisher.financecode || "None"}</dd>
              <dt className="text-muted-foreground">Media types</dt>
              <dd>
                {mediaTypes.length > 0 ? (
                  <div className={mediaChannelTagRowClassName}>
                    {mediaTypes.map((label) => (
                      <MediaChannelTag key={label} label={label} />
                    ))}
                  </div>
                ) : (
                  "None ticked"
                )}
              </dd>
            </dl>
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={() => setDetailsOpen(true)}>
                Edit details
              </Button>
              <Button type="button" variant="outline" onClick={() => setKpisOpen(true)}>
                KPIs and targets
              </Button>
              <Link href="/finance/costs/invoices" className="text-sm text-primary underline-offset-4 hover:underline">
                Supplier invoices in Finance (Pay)
              </Link>
            </div>
          </section>
        </TabsContent>
      </Tabs>

      <PublisherDetailsSlideOver
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        publisher={publisher}
        onSuccess={refreshPublisher}
      />
      <PublisherKpiSlideOver
        open={kpisOpen}
        onOpenChange={setKpisOpen}
        publisher={publisher}
        onSuccess={refreshPublisher}
      />
    </div>
  )
}
