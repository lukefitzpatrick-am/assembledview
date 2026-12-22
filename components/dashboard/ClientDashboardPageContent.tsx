"use client"

import Link from "next/link"
import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { PlusCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ViewStateBoundary } from "@/components/ui/ViewStateBoundary"
import { resolveListViewState } from "@/lib/ui/viewState"
import { AnimatePresence, motion, useReducedMotion, type Variants } from "framer-motion"

import { CampaignCardCompact } from "@/components/dashboard/CampaignCardCompact"
import { CampaignStatusPills, type CampaignStatus } from "@/components/dashboard/CampaignStatusPills"
import { HeroBanner } from "@/components/dashboard/HeroBanner"
import { HeroKPIBar } from "@/components/dashboard/HeroKPIBar"
import { SpendingInsightsSection } from "@/components/dashboard/SpendingInsightsSection"
import { UpcomingCampaignsSection } from "@/components/dashboard/UpcomingCampaignsSection"
import { RecentInsightsPanel } from "@/components/insights/RecentInsightsPanel"
import { ClientMeetingsSection } from "@/components/dashboard/ClientMeetingsSection"
import dynamic from "next/dynamic"
import { clientFeatureOn } from "@/lib/features/client"
import { createCampaignHref } from "@/lib/campaignSetup/listRows"
import { ClientIdentitySection } from "@/components/client-hub/ClientIdentitySection"
import type { ClientIdentityRow } from "@/lib/clients/identity"
import { ClientBrainSlideOver } from "@/components/dashboard/modals/ClientBrainSlideOver"
import { ClientDetailsSlideOver } from "@/components/dashboard/modals/ClientDetailsSlideOver"
import {
  ClientInvoicesPanel,
  type ClientInvoicesReady,
  type OutstandingInvoicesFeed,
} from "@/components/dashboard/ClientInvoicesSection"
import {
  CLIENT_INVOICES_SECTION_ID,
  ClientOverdueNotice,
  overdueNoticeFact,
} from "@/components/dashboard/ClientOverdueNotice"
import { ClientFinanceSlideOver } from "@/components/dashboard/modals/ClientFinanceSlideOver"
import { ClientKpiSlideOver } from "@/components/dashboard/modals/ClientKpiSlideOver"
import { ChartSkeleton } from "@/components/dashboard/skeletons"
import {
  computePlannedSpendTotals,
  dashboardCardSpentAmount,
  expectedTileUsesCampaignBudget,
} from "@/lib/dashboard/plannedSpendConsistency"
import {
  campaignMonthsFromStacked,
  exactAuFyStartYear,
} from "@/lib/dashboard/clientDateRange"
import { fyDisplayLabel } from "@/lib/finance/months"
import DateRangeSelector from "@/components/dashboard/shared/DateRangeSelector"
import { applyAssumedToHubTotals, EMPTY_DELIVERED_TOTALS_WITH_AS_OF } from "@/lib/delivery/deliveredTotals"
import { formatDateShort } from "@/lib/format/date"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isCampaignDueToStart } from "@/lib/dashboard/homeBrief"
import type { WebReportAdminStatus } from "@/lib/webReport/admin/status"
import type { Campaign as LegacyCampaign, ClientDashboardData as LegacyClientDashboardData } from "@/lib/types/dashboard"
import { HubTabBar } from "@/components/client-hub/HubTabBar"
import { HubOverview, type HubOverviewCampaign } from "@/components/client-hub/HubOverview"
import { HubWebTab } from "@/components/client-hub/HubWebTab"
import { HubMediaResults } from "@/components/client-hub/HubMediaResults"
import { ClientBrainPanel } from "@/components/dashboard/ClientBrainPanel"
import { ClientCreativePicker, type ClientCampaignOption } from "@/components/creative/ClientCreativePicker"
import { hubTabHref, parseHubTab, type HubTab } from "@/lib/clients/hubTabs"
import type { SetupStatus } from "@/lib/clientOnboarding/rules"
import { HubOnboardingTab } from "@/components/client-hub/HubOnboardingTab"

/** Codex work view (P1-7), read only; loaded only when shown. */
const CodexWorkPanel = dynamic(() => import("@/components/codex-read/CodexWorkPanel"), { ssr: false })

/** Derive a freshness caption from Snowflake delivery `asOf` — never invent relative times. */
function formatDeliveryFreshness(asOf: string | undefined): string | null {
  if (!asOf?.trim()) return null
  const label = formatDateShort(`${asOf.trim()}T00:00:00`)
  if (label === "—") return null
  const short = label.replace(/\s+\d{4}$/, "")
  return `Delivery as of ${short}`
}

export type CampaignLinkMode = "tenant" | "adminHub"

export interface ClientDashboardPageContentProps {
  slug: string
  clientData: LegacyClientDashboardData
  campaignLinkMode?: CampaignLinkMode
  /** Client-role viewers get "Welcome back". Admin and staff get the client name. */
  viewerIsClient?: boolean
  headerDescription?: string
  rangeStartISO: string
  rangeEndISO: string
  defaultRangeStartISO: string
  defaultRangeEndISO: string
  /** Server-read `ACCOUNTS_CONTACT_EMAIL`. Omitted when unset. */
  accountsContactEmail?: string | null
  /** Client hub only: Web & search status for the chip. Null when the read failed. */
  webReportStatus?: WebReportAdminStatus | null
  /** Client hub only (Q715 option 3): first toolbar item (View as client), and the header facts card. */
  hubToolbar?: ReactNode
  hubFacts?: ReactNode
  /** UX1 item 8: the client hub's Identity rows (admin hub only). */
  identityRows?: ClientIdentityRow[] | null
  /**
   * Client hub only (Q370/Q375): the tab the page opened on. Staff only (Q374);
   * the client dashboard never passes it and keeps its single long page.
   */
  hubTab?: HubTab
  /** Client hub Creative tab: the client's Meta page id, resolved server-side. */
  creativeMetaPageId?: string
  /** Client set-up status (CC1); null when there is none or before SQL 0168. Drives the Onboarding tab (Q640). */
  setupStatus?: SetupStatus | null
}

/** `/api/dashboard/[slug]/delivered` response shape — see `getDeliveredTotalsForClient`. */
type DeliveredTotalsResponse = {
  partial?: boolean
  failedSources?: string[]
  spendToDate: number
  impressions: number
  hasDelivery: boolean
  asOf: string
  includesEstimatedSpend?: boolean
  assumedSpend?: number
  assumedInBooked?: number
}

type DashboardCampaign = {
  id: string
  name: string
  mbaNumber: string
  status: CampaignStatus | "paused"
  /**
   * Raw server campaign status (booked/approved/completed/draft/planning/...), distinct from
   * `status` above which is the UI bucket ("live"/"planned"/"completed"). Used to scope the
   * "Planned to date" / "Plan committed" KPI tiles to the same campaign set the server used
   * for `clientData.totalSpend` (see `lib/dashboard/plannedSpendConsistency.ts`).
   */
  rawStatus: LegacyCampaign["status"]
  mediaTypes: string[]
  /** Expected spend to date (plan) — same basis as campaign-page Expected Spend. */
  spentAmount: number | null
  totalBudget: number
  months?: Array<{ yearMonth: string; amount: number; platformAmount?: number }>
  startDate?: string
  endDate?: string
  /** Alias of startDate — used by UpcomingCampaignsSection sort/display. */
  launchDate?: string
  href: string
  editHref?: string
  canEdit: boolean
  versionNumber: number
  hasPublishedVersion?: boolean
}

function buildCampaignViewHref(slug: string, mbaNumber: string): string {
  return `/dashboard/${encodeURIComponent(slug)}/${encodeURIComponent(mbaNumber)}`
}

function buildCampaignEditHref(mbaNumber: string, versionNumber: number): string {
  return `/mediaplans/mba/${encodeURIComponent(mbaNumber)}/edit?version=${versionNumber}`
}

function toDashboardCampaign(
  slug: string,
  mode: CampaignLinkMode,
  campaign: LegacyCampaign,
  bucketStatus: CampaignStatus, // "live" | "planned" | "completed" — the server list this came from
  months?: Array<{ yearMonth: string; amount: number; platformAmount?: number }>,
): DashboardCampaign {
  // Card progress binds to expected spend to date (plan pace), NOT Snowflake delivered —
  // same word/basis as campaign-page "Expected Spend".
  const spentApprox = dashboardCardSpentAmount(campaign.expectedSpendToDate)
  const canEdit = mode === "adminHub"
  return {
    id: `${campaign.mbaNumber}-${campaign.version_number}`,
    name: campaign.campaignName,
    mbaNumber: campaign.mbaNumber,
    status: bucketStatus,
    rawStatus: campaign.status,
    mediaTypes: campaign.mediaTypes,
    spentAmount: spentApprox,
    totalBudget: campaign.budget,
    months,
    startDate: campaign.startDate,
    endDate: campaign.endDate,
    launchDate: campaign.startDate,
    href: buildCampaignViewHref(slug, campaign.mbaNumber),
    editHref: canEdit ? buildCampaignEditHref(campaign.mbaNumber, campaign.version_number) : undefined,
    canEdit,
    versionNumber: campaign.version_number,
    hasPublishedVersion: campaign.hasPublishedVersion,
  }
}

export function ClientDashboardPageContent({
  slug,
  clientData,
  campaignLinkMode = "tenant",
  viewerIsClient = false,
  headerDescription,
  rangeStartISO,
  rangeEndISO,
  defaultRangeStartISO,
  defaultRangeEndISO,
  accountsContactEmail,
  webReportStatus = null,
  hubToolbar = null,
  hubFacts = null,
  identityRows = null,
  hubTab,
  creativeMetaPageId = "",
  setupStatus = null,
}: ClientDashboardPageContentProps) {
  const settingUp = setupStatus === "setting_up"
  const isAdmin = campaignLinkMode === "adminHub"
  /** Tabs only on the staff hub with a tab given (Q374: clients unchanged). */
  const tabbed = isAdmin && hubTab !== undefined
  const [tab, setTab] = useState<HubTab>(hubTab ?? "overview")
  useEffect(() => {
    if (!tabbed) return
    const onPop = () => setTab(parseHubTab(new URLSearchParams(window.location.search).get("tab"), settingUp))
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [tabbed, settingUp])
  const openTab = useCallback(
    (next: HubTab) => {
      window.history.pushState(null, "", hubTabHref(slug, next, new URLSearchParams(window.location.search), settingUp))
      setTab(next)
      document.getElementById("client-hub-tabs")?.scrollIntoView({ block: "start" })
    },
    [slug, settingUp],
  )
  /** Is a section on the current tab? Every section shows when the page is not tabbed. */
  const onTab = (id: HubTab) => !tabbed || tab === id
  const clientIdRaw = clientData.clientRecord?.id
  const clientIdForInsights =
    typeof clientIdRaw === "number" && Number.isFinite(clientIdRaw) && clientIdRaw > 0
      ? clientIdRaw
      : typeof clientIdRaw === "string" && /^\d+$/.test(clientIdRaw.trim())
        ? Number(clientIdRaw.trim())
        : null
  const shouldReduceMotion = useReducedMotion()
  const [activeStatus, setActiveStatus] = useState<CampaignStatus>("live")
  const [detailsModalOpen, setDetailsModalOpen] = useState(false)
  const [financeModalOpen, setFinanceModalOpen] = useState(false)
  const [kpisModalOpen, setKpisModalOpen] = useState(false)
  const [brainModalOpen, setBrainModalOpen] = useState(false)
  useEffect(() => {
    if (!isAdmin || typeof window === "undefined") return
    if (window.location.hash !== "#platform-accounts") return
    setDetailsModalOpen(true)
  }, [isAdmin])
  useEffect(() => {
    if (!detailsModalOpen || typeof window === "undefined") return
    if (window.location.hash !== "#platform-accounts") return
    const timer = window.setTimeout(() => {
      document.getElementById("platform-accounts")?.scrollIntoView({ block: "start" })
    }, 50)
    return () => window.clearTimeout(timer)
  }, [detailsModalOpen])
  const monthsByCampaign = useMemo(
    () =>
      campaignMonthsFromStacked(clientData.monthlySpendByCampaign ?? [], {
        rangeStartISO,
        rangeEndISO,
      }),
    [clientData.monthlySpendByCampaign, rangeEndISO, rangeStartISO],
  )

  const allCampaigns = useMemo(
    () =>
      [
        ...clientData.liveCampaignsList.map((c) => ({ c, bucket: "live" as CampaignStatus })),
        ...clientData.planningCampaignsList.map((c) => ({ c, bucket: "planned" as CampaignStatus })),
        ...clientData.completedCampaignsList.map((c) => ({ c, bucket: "completed" as CampaignStatus })),
      ].map(({ c, bucket }) =>
        toDashboardCampaign(slug, campaignLinkMode, c, bucket, monthsByCampaign.get(c.mbaNumber) ?? monthsByCampaign.get(c.campaignName)),
      ),
    [campaignLinkMode, clientData.completedCampaignsList, clientData.liveCampaignsList, clientData.planningCampaignsList, monthsByCampaign, slug],
  )

  const statusCounts = useMemo(
    () =>
      allCampaigns.reduce(
        (acc, campaign) => {
          const key = campaign.status === "paused" ? "planned" : campaign.status
          acc[key] += 1
          return acc
        },
        { live: 0, planned: 0, completed: 0 }
      ),
    [allCampaigns]
  )

  const filteredCampaigns = useMemo(
    () => allCampaigns.filter((campaign) => (campaign.status === "paused" ? "planned" : campaign.status) === activeStatus),
    [activeStatus, allCampaigns]
  )

  const clearStatusFilter = useCallback(() => {
    const order: CampaignStatus[] = ["live", "planned", "completed"]
    const next = order.find((s) => statusCounts[s] > 0) ?? "live"
    setActiveStatus(next)
  }, [statusCounts])

  const campaignsViewState = useMemo(
    () =>
      resolveListViewState({
        loading: false,
        error: null,
        items: allCampaigns,
        visible: filteredCampaigns,
        // Status pill is a filter only when there is an underlying set; when the
        // client has zero campaigns, that is genuine empty (SSR — no list error path).
        filtersActive: false,
        clear: clearStatusFilter,
      }),
    [allCampaigns, filteredCampaigns, clearStatusFilter]
  )

  const upcomingCampaigns = useMemo(() => {
    const todayIso = getMelbourneTodayISO()
    return allCampaigns
      .filter((campaign) => campaign.status === "planned" && isCampaignDueToStart(campaign.launchDate, todayIso, undefined, false))
      .sort((a, b) => new Date(a.launchDate || "").getTime() - new Date(b.launchDate || "").getTime())
  }, [allCampaigns])

  const hubCampaigns = useMemo<HubOverviewCampaign[]>(() => {
    if (!tabbed) return []
    const todayIso = getMelbourneTodayISO()
    return allCampaigns.map((campaign) => ({
      mbaNumber: campaign.mbaNumber,
      status: campaign.status,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      isDueToStart:
        campaign.status === "planned" && isCampaignDueToStart(campaign.launchDate, todayIso, undefined, false),
      name: campaign.name,
      mediaTypes: campaign.mediaTypes,
      href: campaign.href,
      totalBudget: campaign.totalBudget,
    }))
  }, [allCampaigns, tabbed])

  /** Creative tab options: every campaign once, like /dashboard/[slug]/creative. */
  const creativeOptions = useMemo<ClientCampaignOption[]>(() => {
    if (!tabbed) return []
    const seen = new Set<string>()
    const options: ClientCampaignOption[] = []
    for (const campaign of clientData.allCampaigns ?? []) {
      const mbaNumber = String(campaign.mbaNumber ?? "").trim()
      if (!mbaNumber || seen.has(mbaNumber)) continue
      seen.add(mbaNumber)
      options.push({
        mbaNumber,
        campaignName: campaign.campaignName,
        status: campaign.status,
        startDate: campaign.startDate,
        endDate: campaign.endDate,
      })
    }
    return options
  }, [clientData.allCampaigns, tabbed])

  /**
   * KPI-bar (Task 2 / FX-1): "Planned to date" and "Plan committed" share the booked/approved/completed
   * set. With the hub range, committed is elapsed-in-range ÷ planned-in-range — not the same clamp twice.
   */
  const { plannedToDate, plannedBudget, budgetUtilizedPct, platformToDate } = useMemo(
    () => computePlannedSpendTotals(allCampaigns, { rangeStartISO, rangeEndISO }),
    [allCampaigns, rangeEndISO, rangeStartISO]
  )
  const expectedHeadline = platformToDate != null ? platformToDate : plannedToDate
  const bookedBeforeAssumed = platformToDate != null ? plannedToDate - platformToDate : undefined
  const budgetCaption = expectedTileUsesCampaignBudget(allCampaigns) ? "campaign" : "prorated"
  /**
   * One committed figure for the header and the expected-media tile.
   * `useCountUp` used to paint the plan budget (reduced motion starts at the target)
   * and then $0 (the animation's first frames, and the server's null reduced-motion
   * initial state). Neither surface shows a number until this effect commits the
   * same headline (platform expected when `platformAmount` is present).
   */
  const [committedExpected, setCommittedExpected] = useState<{
    toDate: number
    budget: number
  } | null>(null)
  useEffect(() => {
    setCommittedExpected({ toDate: expectedHeadline, budget: plannedBudget })
  }, [expectedHeadline, plannedBudget])
  const expectedLoading =
    committedExpected == null ||
    committedExpected.toDate !== expectedHeadline ||
    committedExpected.budget !== plannedBudget

  /**
   * "Delivered" KPI tile (Task 3) — fetched client-side from `/api/dashboard/[slug]/delivered`
   * so the (Snowflake-backed) read never blocks the SSR paint of the rest of the dashboard.
   * `undefined` = still loading (`deliveredLoading` below). A non-OK response or fetch failure
   * settles to `EMPTY_DELIVERED_TOTALS_WITH_AS_OF` (`hasDelivery: false`) — never a fabricated
   * $0-as-delivered figure, but also never left `undefined` forever, or the tile would spin
   * indefinitely whenever Snowflake is unavailable.
   */
  const [deliveredTotals, setDeliveredTotals] = useState<DeliveredTotalsResponse | undefined>(undefined)
  const [outstandingInvoices, setOutstandingInvoices] = useState<OutstandingInvoicesFeed | null>(null)
  const [invoiceData, setInvoiceData] = useState<ClientInvoicesReady | null>(null)
  useEffect(() => {
    let cancelled = false
    setDeliveredTotals(undefined)
    fetch(`/api/dashboard/${encodeURIComponent(slug)}/delivered?from=${encodeURIComponent(rangeStartISO)}&to=${encodeURIComponent(rangeEndISO)}`)
      .then((res) => (res.ok ? (res.json() as Promise<DeliveredTotalsResponse>) : EMPTY_DELIVERED_TOTALS_WITH_AS_OF))
      .then((data) => {
        if (!cancelled) setDeliveredTotals(data)
      })
      .catch(() => {
        if (!cancelled) setDeliveredTotals(EMPTY_DELIVERED_TOTALS_WITH_AS_OF)
      })
    return () => {
      cancelled = true
    }
  }, [slug, rangeStartISO, rangeEndISO])

  const hubAssumed = applyAssumedToHubTotals({
    deliveredSpend: deliveredTotals?.spendToDate ?? 0,
    bookedNoPlatform: bookedBeforeAssumed ?? null,
    assumedSpend: deliveredTotals?.assumedSpend ?? 0,
    assumedInBooked: deliveredTotals?.assumedInBooked,
  })
  const bookedNoPlatform = hubAssumed.bookedNoPlatform ?? undefined

  const isClientHub = campaignLinkMode === "adminHub"
  const rangeSelector = (
    <Suspense fallback={null}>
      <DateRangeSelector
        presetSet="client"
        campaignStart={defaultRangeStartISO}
        campaignEnd={defaultRangeEndISO}
        variant="minimal"
        showPresets
      />
    </Suspense>
  )
  const deliveryFreshness = formatDeliveryFreshness(deliveredTotals?.asOf)
  const campaignsYtdCount = allCampaigns.length
  const campaignsYtdCaption = "Overlapping the selected range"

  const fyExactYear = exactAuFyStartYear({ rangeStartISO, rangeEndISO })
  const rangeCaption =
    fyExactYear != null
      ? fyDisplayLabel(fyExactYear)
      : `${rangeStartISO} – ${rangeEndISO}`

  /** Fallback when API omits `finance` (`getClientDashboardData` does not populate it yet). No fabricated quarters/transactions. */
  const financeData = {
    totalBudget: plannedBudget,
    ytdSpend: expectedHeadline,
    budgetByQuarter: [],
    spendByMediaType: clientData.spendByMediaType.map((m) => ({
      mediaType: m.mediaType,
      amount: m.amount,
      percentage: m.percentage,
    })),
    recentTransactions: [],
  }

  const loadingFallback = <ChartSkeleton />

  const containerVariants: Variants | undefined = shouldReduceMotion
    ? undefined
    : {
        hidden: { opacity: 0 },
        visible: {
          opacity: 1,
          transition: { staggerChildren: 0.1 },
        },
      }

  const sectionVariants: Variants | undefined = shouldReduceMotion
    ? undefined
    : {
        hidden: { opacity: 0, y: 20 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.4, ease: "easeOut" },
        },
      }

  return (
    <div className="min-h-screen w-full bg-surface-muted">
      <motion.div
        initial={shouldReduceMotion ? undefined : "hidden"}
        animate={shouldReduceMotion ? undefined : "visible"}
        variants={containerVariants}
        className="mx-auto w-full max-w-[1800px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8 xl:px-12 2xl:px-16"
      >
        <motion.section variants={sectionVariants} className="w-full">
          {/* Header: PageHeader. Expected media matches HeroKPIBar below. */}
          <HeroBanner
            clientName={headerDescription ? `${clientData.clientName}` : clientData.clientName}
            clientLogo={clientData.clientLogo ?? undefined}
            brandColour={clientData.brandColour}
            totalSpend={expectedHeadline}
            spendLabel="Expected media to date"
            spendLoading={expectedLoading}
            viewerIsClient={viewerIsClient}
            activeCampaigns={statusCounts.live}
            onOpenDetails={() => setDetailsModalOpen(true)}
            onOpenFinance={() => setFinanceModalOpen(true)}
            onOpenKPIs={() => setKpisModalOpen(true)}
            onOpenBrain={isClientHub ? () => setBrainModalOpen(true) : undefined}
            isAdmin={isAdmin}
            clientHubLayout={isClientHub}
            clientRecord={isClientHub ? clientData.clientRecord : null}
            hubToolbar={isClientHub ? hubToolbar : null}
            hubFacts={isClientHub ? hubFacts : null}
            // Q716: on the tabbed hub the range sits on the tab row, since it only changes the tabs.
            actions={tabbed ? undefined : rangeSelector}
          />
        </motion.section>

        {tabbed ? (
          <div id="client-hub-tabs" className="mt-6 w-full scroll-mt-24 lg:mt-8">
            <div className="flex flex-wrap items-end gap-3 border-b border-border">
              <div className="min-w-0 flex-1">
                <HubTabBar slug={slug} tab={tab} onChange={setTab} campaignCount={allCampaigns.length} settingUp={settingUp} />
              </div>
              <div className="pb-1.5">{rangeSelector}</div>
            </div>
          </div>
        ) : null}

        {invoiceData && overdueNoticeFact(invoiceData) ? (
          <motion.section variants={sectionVariants} className="mt-6 w-full lg:mt-8">
            <ClientOverdueNotice data={invoiceData} accountsContactEmail={accountsContactEmail} />
          </motion.section>
        ) : null}

        {tabbed && tab === "overview" ? (
          <section className="mt-6 w-full lg:mt-8">
            <HubOverview
              campaigns={hubCampaigns}
              overdueCount={invoiceData ? (invoiceData.summary.overdueCount ?? 0) : null}
              overdueCents={invoiceData ? (invoiceData.summary.overdueCents ?? 0) : null}
              outstandingCount={outstandingInvoices ? outstandingInvoices.count : invoiceData ? invoiceData.invoices.length : null}
              webReportStatus={webReportStatus}
              onOpenTab={openTab}
              results={
                <HubMediaResults
                  slug={slug}
                  monthlySpend={clientData.monthlySpend}
                  rangeStartISO={rangeStartISO}
                  rangeEndISO={rangeEndISO}
                />
              }
            />
          </section>
        ) : null}

        {tabbed && tab === "web" ? (
          <section className="mt-6 w-full lg:mt-8">
            <HubWebTab slug={slug} />
          </section>
        ) : null}

        {tabbed && tab === "creative" ? (
          <section className="mt-6 w-full lg:mt-8">
            <ClientCreativePicker campaigns={creativeOptions} metaPageId={creativeMetaPageId} />
          </section>
        ) : null}

        {tabbed && tab === "brain" ? (
          <section className="mt-6 w-full rounded-card border border-border bg-card lg:mt-8">
            <ClientBrainPanel clientName={clientData.clientName} record={clientData.clientRecord ?? null} />
          </section>
        ) : null}

        {tabbed && tab === "onboarding" ? (
          <section className="mt-6 w-full lg:mt-8" aria-label="Client onboarding">
            <HubOnboardingTab clientId={clientIdForInsights} />
          </section>
        ) : null}

        {tabbed && tab === "setup" ? (
          <section className="mt-6 w-full space-y-4 lg:mt-8" aria-label="Client setup">
            <div className="flex flex-wrap items-center gap-3 rounded-card border border-border bg-card p-4">
              <Button type="button" variant="outline" onClick={() => setDetailsModalOpen(true)}>
                Client details and accounts
              </Button>
              <Button type="button" variant="outline" onClick={() => setKpisModalOpen(true)}>
                KPIs and targets
              </Button>
              <Button type="button" variant="outline" onClick={() => setFinanceModalOpen(true)}>
                Finance
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href={`/dashboard/${encodeURIComponent(slug)}/web/builder`}>Edit Web & search report</Link>
              </Button>
              {!settingUp ? (
                <Button type="button" variant="outline" onClick={() => openTab("onboarding")}>
                  {setupStatus ? "Onboarding history" : "Onboarding"}
                </Button>
              ) : null}
            </div>
            {identityRows && identityRows.length > 0 ? <ClientIdentitySection rows={identityRows} /> : null}
          </section>
        ) : null}

        {onTab("campaigns") ? (
        <motion.section variants={sectionVariants} className="mt-6 w-full lg:mt-8">
          {/* HeroKPIBar: averageRoas / roasTrend omitted (fabricated); restore with real KPI aggregation (Domain 10). */}
          {/* totalSpend/totalBudget/budgetUtilized: same booked/approved/completed campaign set +
              planned-spend basis as HeroBanner's "Planned to date" above — see
              lib/dashboard/plannedSpendConsistency.ts. Do NOT swap in clientData.totalSpend or
              the unfiltered totalBudget/totalSpent (different bases — that was the Task 2 bug). */}
          <HeroKPIBar
            totalSpend={expectedHeadline}
            totalBudget={plannedBudget}
            spendLabel="Expected media to date"
            spendLoading={expectedLoading}
            bookedNoPlatform={bookedNoPlatform}
            liveCampaigns={statusCounts.live}
            plannedCampaigns={statusCounts.planned}
            budgetUtilized={budgetUtilizedPct}
            budgetCaption={budgetCaption}
            campaignsYtd={campaignsYtdCount}
            campaignsYtdCaption={campaignsYtdCaption}
            deliveredLoading={deliveredTotals === undefined}
            deliveredToDate={deliveredTotals?.spendToDate}
            deliveredHasData={deliveredTotals?.hasDelivery ?? false}
            deliveredAsOf={deliveredTotals?.asOf}
            deliveredPartial={deliveredTotals?.partial === true}
            deliveredFailedSources={deliveredTotals?.failedSources ?? []}
            deliveredIncludesEstimated={deliveredTotals?.includesEstimatedSpend === true}
            deliveredAssumedSpend={hubAssumed.assumedSpend}
          />
        </motion.section>
        ) : null}

        {onTab("campaigns") ? (
        <motion.section variants={sectionVariants} className="mt-8 w-full space-y-4 lg:mt-10 lg:space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-pacing-ahead" aria-hidden />
            <h2 className="text-lg font-semibold text-foreground">Live now</h2>
            <span className="rounded-full bg-pacing-ahead-bg px-2 py-0.5 text-xs font-medium text-status-ahead-fg">
              {statusCounts.live}
            </span>
            {deliveryFreshness ? (
              <span className="text-xs text-muted-foreground">{deliveryFreshness}</span>
            ) : null}
          </div>
          <Link
            href={`/dashboard/${encodeURIComponent(slug)}`}
            className="text-sm text-primary transition-transform hover:scale-[1.02] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            View all campaigns →
          </Link>
        </div>

        <CampaignStatusPills activeStatus={activeStatus} counts={statusCounts} onChange={setActiveStatus} />

        <ViewStateBoundary
          state={campaignsViewState}
          emptyTitle="No campaigns yet"
          emptyMessage="Create a campaign for this client to get started."
          emptyAction={
            <Button type="button" asChild>
              <Link href={createCampaignHref(clientFeatureOn("campaign_shell_create"))}>
                <PlusCircle className="mr-2 h-4 w-4" />
                Create campaign
              </Link>
            </Button>
          }
          filteredEmptyTitle="No campaigns in this status"
          filteredEmptyMessage="Clear filters to jump to a status that has campaigns."
        >
          {(campaigns) => (
          <motion.div
            layout
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5 xl:grid-cols-4 xl:gap-6"
          >
            <AnimatePresence initial={false} mode="popLayout">
            {campaigns.map((campaign) => (
              <motion.div
                key={campaign.id}
                layout
                initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
                animate={shouldReduceMotion ? undefined : { opacity: 1, y: 0 }}
                exit={shouldReduceMotion ? undefined : { opacity: 0, y: -10 }}
                transition={shouldReduceMotion ? undefined : { duration: 0.25, ease: "easeOut" }}
              >
                <CampaignCardCompact
                  id={campaign.id}
                  name={campaign.name}
                  mbaNumber={campaign.mbaNumber}
                  status={campaign.status}
                  mediaTypes={campaign.mediaTypes}
                  startDate={campaign.startDate}
                  endDate={campaign.endDate}
                  spentAmount={campaign.spentAmount}
                  totalBudget={campaign.totalBudget}
                  href={campaign.href}
                  editHref={campaign.editHref}
                  canEdit={campaign.canEdit}
                  versionNumber={campaign.versionNumber}
                  hasPublishedVersion={campaign.hasPublishedVersion}
                  clientSlug={slug}
                  clientName={clientData.clientName}
                  viewLinkAriaLabel={isClientHub ? `View campaign dashboard: ${campaign.name}` : undefined}
                  brandColour={clientData.brandColour}
                />
              </motion.div>
            ))}
            </AnimatePresence>
          </motion.div>
          )}
        </ViewStateBoundary>
        </motion.section>
        ) : null}

        <motion.section
          id={CLIENT_INVOICES_SECTION_ID}
          variants={sectionVariants}
          className="mt-8 w-full scroll-mt-24 lg:mt-10"
          // Kept mounted on every tab: the Overview counters read its invoices.
          hidden={!onTab("invoices")}
        >
          <ClientInvoicesPanel
            slug={slug}
            onOutstanding={setOutstandingInvoices}
            onInvoices={setInvoiceData}
          />
        </motion.section>

        {onTab("campaigns") ? (
        <motion.section variants={sectionVariants} className="mt-8 w-full lg:mt-10">
          <Suspense fallback={loadingFallback}>
            <SpendingInsightsSection
              monthlyData={clientData.monthlySpend}
              monthlySpendByCampaign={clientData.monthlySpendByCampaign}
              campaignData={clientData.spendByCampaign}
              mediaTypeData={clientData.spendByMediaType}
              brandColour={clientData.brandColour}
              rangeCaption={rangeCaption}
              isExactAuFy={fyExactYear != null}
              slug={slug}
            />
          </Suspense>
        </motion.section>
        ) : null}

        {isAdmin && clientIdForInsights != null && onTab("work") ? (
          <motion.section variants={sectionVariants} className="mt-8 w-full lg:mt-10">
            <RecentInsightsPanel
              title="Recent insights"
              apiQuery={`clientId=${clientIdForInsights}&limit=5`}
              hrefQuery={{ clientId: String(clientIdForInsights) }}
              emptyMessage="No insights yet for this client. Generate a performance report to seed the library."
            />
          </motion.section>
        ) : null}

        {isClientHub && isAdmin && clientIdForInsights != null && onTab("work") ? (
          <motion.section variants={sectionVariants} className="mt-8 w-full lg:mt-10">
            <ClientMeetingsSection clientId={clientIdForInsights} />
          </motion.section>
        ) : null}

        {/* Codex work view (P1-7), read only; renders nothing unless codex_work_views is on and Codex lets this admin in. */}
        {isClientHub && isAdmin && clientIdForInsights != null && onTab("work") ? (
          <motion.section variants={sectionVariants} className="mt-8 w-full lg:mt-10">
            <CodexWorkPanel kind="client" refValue={String(clientIdForInsights)} label="Work in Tasks" showMeetings={false} />
          </motion.section>
        ) : null}

        {!tabbed && isClientHub && isAdmin && identityRows && identityRows.length > 0 ? (
          <motion.section variants={sectionVariants} className="mt-8 w-full lg:mt-10">
            <ClientIdentitySection rows={identityRows} />
          </motion.section>
        ) : null}

        {onTab("campaigns") ? (
        <motion.section variants={sectionVariants} className="mt-8 w-full lg:mt-10">
          <UpcomingCampaignsSection
            campaigns={upcomingCampaigns}
            maxItems={4}
            viewAllHref={`/dashboard/${encodeURIComponent(slug)}?status=planned`}
          />
        </motion.section>
        ) : null}

      </motion.div>

      {isAdmin && (
        <>
          <ClientDetailsSlideOver
            open={detailsModalOpen}
            onOpenChange={setDetailsModalOpen}
            clientRecord={clientData.clientRecord ?? null}
            brandColour={clientData.brandColour}
          />

          <ClientFinanceSlideOver
            open={financeModalOpen}
            onOpenChange={setFinanceModalOpen}
            finance={{
              ...(clientData.finance ?? financeData),
              outstandingInvoices: outstandingInvoices ?? undefined,
            }}
            onDownloadReport={() => window.print()}
            variant={campaignLinkMode === "adminHub" ? "clientHub" : "default"}
            brandColour={clientData.brandColour}
            {...(campaignLinkMode === "adminHub"
              ? {
                  clientName: clientData.clientName,
                  clientRecord: clientData.clientRecord ?? null,
                }
              : {})}
          />

          <ClientKpiSlideOver
            open={kpisModalOpen}
            onOpenChange={setKpisModalOpen}
            urlSlug={slug}
            clientName={
              typeof clientData.clientRecord?.mp_client_name === "string" &&
              clientData.clientRecord.mp_client_name.trim()
                ? clientData.clientRecord.mp_client_name.trim()
                : slug
            }
            brandColour={clientData.brandColour}
          />

          {isClientHub ? (
            <ClientBrainSlideOver
              open={brainModalOpen}
              onOpenChange={setBrainModalOpen}
              clientName={clientData.clientName}
              clientRecord={clientData.clientRecord ?? null}
              brandColour={clientData.brandColour}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
