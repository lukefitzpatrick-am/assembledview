"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import Link from "next/link"

import { connectHref, Row, Status, useMyList } from "@/components/ava/MyListPanel"
import { ChartExportToolbar, exportCsv, StackedBarChart } from "@/components/charts/system"
import { downloadChartPngWithLegend } from "@/components/dashboard/chartPngWithLegend"
import { chartExportFilename } from "@/lib/charts/chartExport"
import { PageHeader } from "@/components/layout/PageHeader"
import { greetingFirstName, melbourneDayPart } from "@/components/layout/pageTitleCopy"
import { lineDeepDiveHref } from "@/lib/pacing/lines/lineDeepDive"
import { useLineActions } from "@/components/pacing/lines/useLineActions"
import { MyCampaignsToggle } from "@/components/pacing/lines/MyCampaignsToggle"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { Button } from "@/components/ui/button"
import { useAuthContext } from "@/contexts/AuthContext"
import { createCampaignHref, homeShellCampaigns, type ShellApiRow } from "@/lib/campaignSetup/listRows"
import { clientFeatureOn } from "@/lib/features/client"
import type { MyMeeting } from "@/lib/ava/inbox/graphRead"
import type { MyListBuckets, MyListItem } from "@/lib/ava/inbox/myList"
import type { MyList } from "@/lib/ava/inbox/myListRead"
import { clearAssistantContext, openAvaChat, setAssistantContext } from "@/lib/assistantBridge"
import { formatHomeStartDay, plannedBarsFromClientMonths, type HomeMonthBar } from "@/lib/dashboard/homeBrief"
import {
  bucketMeetings,
  campaignElapsed,
  clientSpendChart,
  clientSpendCsvRows,
  groupStarts,
  homeBrief,
  homeCampaignLists,
  homeDayLabel,
  plannedThisMonth,
  splitLanes,
  summarisePacing,
  trendBars,
  type BriefPart,
  type HomeCampaign,
  type HomePacing,
  type HomePlanRow,
  type MeetingBuckets,
  type StartDay,
} from "@/lib/dashboard/homeLanes"
import { shapeMyDay, type MyDay } from "@/lib/dashboard/myDay"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { formatMoneyCompact } from "@/lib/format/money"
import { formatWholeMoney } from "@/lib/pacing/channel/lineCardFormat"
import type { PacingLinesResponse } from "@/lib/pacing/lines/types"

const CARD = "rounded-card bg-card p-5"
const LINK = "text-sm font-semibold text-foreground underline-offset-4 hover:underline"
const LABEL = "text-[11px] font-bold uppercase tracking-wide text-muted-foreground"

type Load<T> = T | "loading" | "error"
type PacingState = Load<{ data: PacingLinesResponse } | "building">

const LOAD_TIMEOUT_MS = 20_000

/** Fetch JSON once; `null` for 204 and 404 (not built yet, or switched off); "error" after 20s with no answer. */
function useJson<T>(url: string): Load<T | null> {
  const [state, setState] = useState<Load<T | null>>("loading")
  useEffect(() => {
    if (!url) {
      setState(null)
      return
    }
    const stop = new AbortController()
    // A card whose read never answers shows its error after 20s instead of loading for ever.
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      stop.abort()
    }, LOAD_TIMEOUT_MS)
    fetch(url, { credentials: "include", signal: stop.signal })
      .then(async (r) => setState(r.status === 204 || r.status === 404 ? null : r.ok ? ((await r.json()) as T) : "error"))
      .catch(() => {
        if (timedOut || !stop.signal.aborted) setState("error")
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [url])
  return state
}

type MeetingsResponse = { meetings: MyMeeting[]; needs?: "calendar"; unavailable?: string }

/**
 * Admin home (option 6, 9 Dec; HOME3): a short brief and the numbers on top,
 * then Tasks, Meetings and Activity starting as three lanes of equal height,
 * then spend by month by client and the live and due-to-start campaigns.
 * Each card in a row is the same height; a long card scrolls inside itself.
 * My campaigns / All campaigns (followed plus owned, the Pacing rule and the
 * same remembered choice) filters pacing, line starts, the brief, the chart
 * and the campaign lists; tasks and meetings are the person's own either way.
 */
export function AdminHome() {
  const { user } = useAuthContext()
  const today = getMelbourneTodayISO()
  const my = useMyList()
  const mine = useMyCampaigns(true)
  // Mine/All is known once the person's campaigns load (or fail, or pass 8s, then All): until then the filtered cards wait, so they never show everyone's first.
  const mineReady = mine.ready
  const meetingsRaw = useJson<MeetingsResponse>("/api/ava/my-list/meetings")
  const plansRaw = useJson<HomePlanRow[]>("/api/media_plans")
  const months = useJson<{ data?: unknown }>("/api/dashboard/global-monthly-client-spend")
  const shellsOn = clientFeatureOn("campaign_shell_create")
  const shellsRaw = useJson<{ shells?: ShellApiRow[] }>(shellsOn ? "/api/campaigns/setup" : "")
  const priorities = useJson<unknown>("/api/ava/my-priorities")
  const linesRaw = useJson<PacingLinesResponse>("/api/pacing/lines?stored=1")
  const missingRaw = useJson<{ missing?: { label: string }[] }>(clientFeatureOn("data_quality_queue") ? "/api/data-quality/missing" : "")
  const missing = typeof missingRaw === "object" && missingRaw?.missing ? missingRaw.missing : []
  const pacingState: PacingState = useMemo(
    () => (linesRaw === "loading" || linesRaw === "error" ? linesRaw : linesRaw === null ? "building" : { data: linesRaw }),
    [linesRaw],
  )
  const viewDay = typeof pacingState === "object" ? pacingState.data.asOfDate : ""
  const actions = useLineActions(true, viewDay)

  const pacing: HomePacing | null = useMemo(
    () =>
      typeof pacingState === "object" && mineReady
        ? summarisePacing(pacingState.data.lines.filter((l) => mine.shows(l.mba)), pacingState.data.countToDate, actions.marks, viewDay)
        : null,
    [pacingState, actions.marks, viewDay, mine, mineReady],
  )
  const list = typeof my.list === "object" ? my.list : null
  const lanes = useMemo(() => (list ? splitLanes(list.buckets, mine.shows) : null), [list, mine])
  const meetings: MeetingBuckets | null = useMemo(
    () => (meetingsRaw !== "loading" && meetingsRaw !== "error" && meetingsRaw ? bucketMeetings(meetingsRaw.meetings, today) : null),
    [meetingsRaw, today],
  )
  const plans = plansRaw !== "loading" && plansRaw !== "error" && Array.isArray(plansRaw) ? plansRaw : null
  const shellItems = useMemo(
    () =>
      shellsRaw !== "loading" && shellsRaw !== "error" && shellsRaw && mineReady
        ? homeShellCampaigns(shellsRaw.shells ?? [], Date.now(), mine.shows)
        : null,
    [shellsRaw, mine, mineReady],
  )
  const campaigns = useMemo(() => (plans && mineReady ? homeCampaignLists(plans, today, mine.shows) : null), [plans, today, mine, mineReady])
  // Mine: the clients of your campaigns (the chart is by client, not by campaign).
  const myClients = useMemo(
    () =>
      mine.on && plans
        ? new Set(plans.filter((p) => mine.shows(p.mba_number ?? "")).map((p) => (p.mp_client_name ?? "").trim().toLowerCase()))
        : null,
    [mine, plans],
  )
  const startDays = useMemo(
    () => (lanes ? groupStarts([...lanes.starts.today, ...lanes.starts.thisWeek, ...lanes.starts.later]) : []),
    [lanes],
  )
  const brief = useMemo(
    () =>
      homeBrief({
        pacing,
        overdue: lanes ? lanes.tasks.today.filter((i) => i.overdue) : [],
        meetingsToday: meetings ? meetings.today.length : 0,
        startDays,
        lineHref: lineDeepDiveHref,
      }),
    [pacing, lanes, meetings, startDays],
  )
  const monthRows = months !== "loading" && months !== "error" && months && Array.isArray(months.data) ? (months.data as Parameters<typeof clientSpendChart>[0]) : null
  const bars = monthRows ? plannedBarsFromClientMonths(monthRows as Parameters<typeof plannedBarsFromClientMonths>[0], today) : null
  // Mine waits for the plan list, so the chart never shows everyone's first.
  const chart = useMemo(
    () => (monthRows && mineReady && (!mine.on || myClients) ? clientSpendChart(monthRows, myClients) : null),
    [monthRows, mineReady, mine.on, myClients],
  )
  const spendRef = useRef<HTMLDivElement | null>(null)
  const spendTitle = `Spend by month by client${mine.on ? ", clients of your campaigns" : ""}`
  // Mine needs the plan list to know your clients: without it the chart can't be filtered.
  const chartFailed = months === "error" || (mine.on && plansRaw === "error")
  const myDay: MyDay | null = priorities !== "loading" && priorities !== "error" && priorities ? shapeMyDay(priorities) : null

  const firstName = greetingFirstName(user)
  const title = `Good ${melbourneDayPart()},`
  const briefText = brief.map((s) => s.map((p) => (typeof p === "string" ? p : p.text)).join("")).join(" ")

  // Ava knows what the home screen says.
  useEffect(() => {
    setAssistantContext({
      pageContext: {
        route: { pathname: "/dashboard" },
        fields: [],
        generatedAt: new Date().toISOString(),
        pageText: {
          title: `${title} ${firstName}.`,
          headings: [`${title} ${firstName}.`, "Tasks", "Meetings", "Activity starting", "Live campaigns", "Due to start", "Spend by month by client"],
          breadcrumbs: ["Home"],
        },
        state: { loading: my.list === "loading", error: null, brief: briefText },
      },
    })
  }, [title, firstName, briefText, my.list])
  useEffect(() => () => clearAssistantContext(), [])

  return (
    <div className="flex h-full w-full flex-col gap-4 px-4 pb-10 pt-6 max-[375px]:pb-28 md:px-6">
      <PageHeader
        title={title}
        accent={firstName}
        lede={homeDayLabel(today)}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-9" onClick={() => openAvaChat({ message: "What should I do today?" })}>
              Ask Ava
            </Button>
            {/* A plain link, so it works the moment the page shows, before its scripts have loaded. */}
            <Button asChild className="h-9 whitespace-nowrap">
              <Link href={createCampaignHref(shellsOn)}>Create campaign</Link>
            </Button>
          </div>
        }
      />

      {missing.length ? (
        // Q452: missing data only (a source that did not sync while a live plan line expects it).
        <p role="note" className="rounded-card border border-border bg-tone-critical-bg px-4 py-3 text-sm text-foreground">
          Missing data today: {missing.map((m) => m.label).join(", ")}.{" "}
          <Link href="/data-quality/sources" className={LINK}>
            Check data sources
          </Link>
        </p>
      ) : null}

      <div className="flex min-h-9 flex-wrap items-center gap-3">
        {!mineReady ? null : mine.available ? (
          <>
            <MyCampaignsToggle on={mine.on} count={mine.count} onChange={mine.set} />
            <p className="text-[13px] text-muted-foreground">
              {mine.on ? "Pacing, line starts, spend and campaigns show the campaigns you follow or own." : "Showing every campaign."}
            </p>
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Showing every campaign. Follow a campaign (the star on <Link href="/mediaplans" className={LINK}>Campaigns</Link>) to see only yours here.
          </p>
        )}
      </div>

      {/* Top row: every card stretches to the row's height. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section aria-labelledby="home-brief" className={`${CARD} flex flex-col gap-3 border-l-4 border-l-accent lg:col-span-7`}>
          <h2 id="home-brief" className={LABEL}>Today in brief</h2>
          {pacingState === "loading" || my.list === "loading" || !mineReady ? (
            <p className="text-sm text-muted-foreground">Reading your day.</p>
          ) : brief.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to flag yet. Your tasks and line starts appear below as they come in.</p>
          ) : (
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-foreground marker:text-muted-foreground">
              {brief.map((sentence, i) => (
                <li key={i}>{sentence.map((part, j) => <BriefBit key={j} part={part} />)}</li>
              ))}
            </ul>
          )}
          <p className="mt-auto text-[12px] text-muted-foreground">Written from your tasks, line starts and pacing, by rule. Ex GST.</p>
        </section>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-5">
          <Tile label="Planned this month" href="/finance/investment">
            {bars === null ? (
              <Muted>{months === "error" ? "Planned spend could not be loaded." : "Loading."}</Muted>
            ) : (
              <PlannedFigure bars={bars} />
            )}
          </Tile>
          <Tile label="Month end" href="/finance/invoicing">
            {priorities === "loading" ? (
              <Muted>Loading.</Muted>
            ) : myDay?.monthEnd.ok ? (
              <>
                <p className="num text-2xl font-bold text-foreground">{myDay.monthEnd.value.ready} ready</p>
                <Muted>{myDay.monthEnd.value.held} held above plan · {myDay.monthEnd.value.monthLabel}</Muted>
              </>
            ) : (
              <Muted>Open Invoicing to see what&apos;s ready to send.</Muted>
            )}
          </Tile>
          <PacingBox state={mineReady ? pacingState : "loading"} pacing={pacing} mineOn={mine.on} />
        </div>
      </div>

      {list ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Status list={list} scan={my.scan} />
          <Button type="button" size="sm" variant="ghost" disabled={my.busy} onClick={() => void my.refresh()}>
            {my.busy ? "Reading…" : list.lastScan ? "Refresh my list" : "Read my mail and Teams"}
          </Button>
        </div>
      ) : null}

      {/* Lanes: as tall as their content up to 36rem (then they scroll inside); the row takes the tallest. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Lane title="Tasks" count={lanes ? countOf(lanes.tasks) : null} link={{ href: "/tasks", label: "Open Tasks" }}>
          <LaneBody my={my.list} list={list} buckets={lanes?.tasks} empty="No open tasks or suggestions for you." onChanged={my.load} />
        </Lane>
        <Lane title="Meetings" count={meetings ? countOf(meetings) : null}>
          <MeetingsBody state={meetingsRaw} buckets={meetings} />
        </Lane>
        <Lane title="Activity starting" count={lanes && mineReady ? countOf(lanes.starts) : null} link={{ href: "/mediaplans", label: "Campaigns" }}>
          {list && !mineReady ? <Muted>Loading.</Muted> : list ? <StartsBody days={startDays} /> : <LaneBody my={my.list} list={null} empty="" onChanged={my.load} />}
        </Lane>
      </div>

      {shellsOn && shellItems && shellItems.length > 0 ? (
        <CampaignCard
          title="New campaigns, no plan yet"
          state={mineReady ? (shellsRaw === "error" ? "error" : []) : "loading"}
          items={shellItems}
          when={(c) => {
            const due = shellItems.find((x) => x.mba === c.mba)?.responseDue
            return due ? `response due ${formatHomeStartDay(due)}` : ""
          }}
          empty="No new campaigns waiting for a plan."
        />
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CampaignCard title="Live campaigns" state={mineReady ? plansRaw : "loading"} items={campaigns?.live ?? null} when={(c) => `ends ${formatHomeStartDay(c.end)}`} empty="No live campaigns." elapsedOn={today} />
        <CampaignCard title="Due to start" state={mineReady ? plansRaw : "loading"} items={campaigns?.dueToStart ?? null} when={(c) => `starts ${formatHomeStartDay(c.start)}`} empty="Nothing starts in the next 10 days." />
      </div>

      <section aria-labelledby="home-spend" className={`${CARD} flex flex-col gap-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="home-spend" className="text-base font-bold text-foreground">
            {spendTitle}
          </h2>
          <div className="flex items-center gap-3">
            <Link href="/finance/investment" className={LINK}>Finance</Link>
            {chart && chart.total > 0 ? (
              <ChartExportToolbar
                onPng={() =>
                  void downloadChartPngWithLegend(
                    spendRef.current,
                    spendTitle,
                    // The chart's own series colours (BarChart's default palette).
                    chart.series.map((s, i) => ({ label: s.label, colour: `var(--av-chart-${(i % 8) + 1})` })),
                    chartExportFilename("home", spendTitle, "png"),
                  )
                }
                onCsv={() => {
                  if (!monthRows) return
                  const csv = clientSpendCsvRows(monthRows, myClients)
                  exportCsv(csv.rows, chartExportFilename("home", spendTitle, "csv"), csv.columns)
                }}
              />
            ) : null}
          </div>
        </div>
        {chartFailed ? (
          <Muted>Spend by month could not be loaded.</Muted>
        ) : !chart ? (
          <Muted>Loading spend by month.</Muted>
        ) : chart.total === 0 ? (
          <Muted>No planned spend this financial year{mine.on ? " for the clients of your campaigns" : ""}.</Muted>
        ) : (
          <div ref={spendRef}>
            <StackedBarChart data={chart.data} xKey="month" series={chart.series} valueFormat="dollars" plotHeight={260} yAxisWidth={64} />
          </div>
        )}
        <p className="text-[12px] text-muted-foreground">
          This financial year, July first, from published plans. Ex GST.{mine.on ? " Whole client spend for each client with a campaign you follow or own." : ""}
        </p>
      </section>

      <nav aria-label="More" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <span>Also:</span>
        <Link href="/mediaplans" className={LINK}>All campaigns</Link>
        <Link href="/pacing" className={LINK}>Pacing today</Link>
        <Link href="/data-quality" className={LINK}>Data quality</Link>
      </nav>
    </div>
  )
}

function BriefBit({ part }: { part: BriefPart }) {
  if (typeof part === "string") return <>{part}</>
  return (
    <Link href={part.href} className="font-semibold text-foreground underline decoration-1 underline-offset-4 hover:decoration-2">
      {part.text}
    </Link>
  )
}

function Muted({ children }: { children: ReactNode }) {
  return <p className="text-[13px] text-muted-foreground">{children}</p>
}

function Tile({ label, href, children }: { label: string; href: string; children: ReactNode }) {
  return (
    <Link href={href} className={`${CARD} flex flex-col gap-1 outline-none ring-offset-background hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring`}>
      <span className={LABEL}>{label}</span>
      {children}
    </Link>
  )
}

function PlannedFigure({ bars }: { bars: HomeMonthBar[] }) {
  const month = plannedThisMonth(bars)
  if (!month) return <Muted>No planned spend this month.</Muted>
  const { now, before, changePct } = month
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="num text-2xl font-bold text-foreground">{formatMoneyCompact(now.planned, { millionScale: "home-spend" })}</p>
        <Muted>
          {changePct === null || !before ? "From published plans" : `${changePct >= 0 ? "Up" : "Down"} ${Math.abs(changePct)}% on ${before.month}`}
        </Muted>
      </div>
      <Trend bars={trendBars(bars)} />
    </div>
  )
}

/** Six months of planned spend up to this one, this month darker. Decorative: the figure beside it carries the number. */
function Trend({ bars }: { bars: ReturnType<typeof trendBars> }) {
  if (bars.length < 2) return null
  return (
    <div aria-hidden="true" className="flex h-9 shrink-0 items-end gap-1">
      {bars.map((b) => (
        <span key={b.month} title={b.month} className={`w-2.5 rounded-sm ${b.inProgress ? "bg-primary" : "bg-muted"}`} style={{ height: `${Math.max(8, b.height * 100)}%` }} />
      ))}
    </div>
  )
}

function ElapsedBar({ share }: { share: number | null }) {
  if (share === null) return null
  const pct = Math.round(share * 100)
  return (
    <div role="img" aria-label={`${pct}% of its dates gone`} className="mx-1 mb-2 h-1.5 overflow-hidden rounded-pill bg-muted">
      <div className="h-full rounded-pill bg-primary" style={{ width: `${pct}%` }} />
    </div>
  )
}

function PacingBox({ state, pacing, mineOn }: { state: PacingState; pacing: HomePacing | null; mineOn: boolean }) {
  const c = pacing?.counts
  const amber = c ? c.behind + c.ahead + c.kpi_off : 0
  const coral = c ? c.over_pacing + c.no_delivery : 0
  const onTrack = pacing ? Math.max(0, pacing.inFlight - amber - coral) : 0
  return (
    <Link href="/pacing" className={`${CARD} flex flex-col gap-2 outline-none ring-offset-background hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring sm:col-span-2`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className={LABEL}>{mineOn ? "Pacing, your campaigns" : "Pacing, all live lines"}</span>
        <span className="text-sm font-semibold text-foreground">Open Pacing today</span>
      </span>
      {state === "loading" ? (
        <Muted>Loading pacing.</Muted>
      ) : state === "building" ? (
        <Muted>Today&apos;s pacing has not built yet. It builds each morning.</Muted>
      ) : state === "error" || !pacing ? (
        <Muted>Pacing could not be loaded.</Muted>
      ) : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="num text-2xl font-bold text-foreground">
              {pacing.open.length === 0 ? "Nothing needs action" : `${pacing.open.length} line${pacing.open.length === 1 ? "" : "s"} need action`}
            </span>
            {pacing.atStake > 0 ? <span className="num text-sm font-bold text-tone-critical-fg">{formatWholeMoney(pacing.atStake)} at stake</span> : null}
          </p>
          <span
            role="img"
            aria-label={`${pacing.inFlight} live lines: ${onTrack} on track, ${amber} behind, ahead or off a KPI, ${coral} over pacing or with no delivery`}
            className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-fill-track"
          >
            <span className="bg-pacing-on-track" style={{ flexGrow: onTrack }} />
            <span className="bg-pacing-behind" style={{ flexGrow: amber }} />
            <span className="bg-pacing-critical" style={{ flexGrow: coral }} />
          </span>
          <span className="flex flex-wrap gap-x-4 text-[12px] text-muted-foreground">
            <span>On track {onTrack}</span>
            <span>Behind, ahead or off a KPI {amber}</span>
            <span>Over pacing or no delivery {coral}</span>
          </span>
        </>
      )}
    </Link>
  )
}

const countOf = (b: { today: unknown[]; thisWeek: unknown[]; later: unknown[] }) => b.today.length + b.thisWeek.length + b.later.length

function Lane({
  title,
  count,
  link,
  height = "max-h-[36rem]",
  children,
}: {
  title: string
  count: number | null
  link?: { href: string; label: string }
  height?: string
  children: ReactNode
}) {
  return (
    <section aria-label={title} className={`${CARD} flex flex-col gap-3 ${height}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-base font-bold text-foreground">
          {title}
          {count !== null ? <span className="num rounded-pill bg-muted px-2 text-xs font-semibold text-muted-foreground">{count}</span> : null}
        </h2>
        {link ? <Link href={link.href} className={LINK}>{link.label}</Link> : null}
      </div>
      <div role="region" className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2" tabIndex={0} aria-label={`${title} list`}>
        {children}
      </div>
    </section>
  )
}

function LaneBody(props: {
  my: ReturnType<typeof useMyList>["list"]
  list: MyList | null
  buckets?: MyListBuckets
  empty: string
  onChanged: () => Promise<void>
}) {
  if (props.my === "loading") return <Muted>Loading.</Muted>
  if (props.my === "error") return <Muted>My list could not be loaded.</Muted>
  if (props.my === "hidden" || !props.list || !props.buckets) {
    return <Muted>Your list isn&apos;t switched on for you yet. Tasks and line starts show in Tasks and Campaigns meanwhile.</Muted>
  }
  const { today, thisWeek, later } = props.buckets
  if (today.length + thisWeek.length + later.length === 0) return <Muted>{props.empty}</Muted>
  const group = (title: string, items: MyListItem[]) =>
    items.length === 0 ? null : (
      <div className="flex flex-col gap-2">
        {title ? <p className={LABEL}>{title}</p> : null}
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <Row key={item.key} item={item} clients={props.list!.clients} onChanged={props.onChanged} />
          ))}
        </ul>
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      {group("Today", today)}
      {group("This week", thisWeek)}
      {later.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-foreground">Later ({later.length})</summary>
          {group("", later)}
        </details>
      ) : null}
    </div>
  )
}

function StartsBody({ days }: { days: StartDay[] }) {
  if (days.length === 0) return <Muted>No lines start in the next 10 working days.</Muted>
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[12px] text-muted-foreground">By day, then campaign. Campaigns you follow come first. Open a campaign to see its lines.</p>
      {days.map((day) => (
        <div key={day.day} className="flex flex-col gap-1">
          <p className={LABEL}>
            {homeDayLabel(day.day)} · {day.lines} line{day.lines === 1 ? "" : "s"}
          </p>
          {day.campaigns.map((c) => (
            <details key={c.key}>
              <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm text-foreground">
                <span className="min-w-0 truncate font-semibold">
                  <span aria-hidden="true" className="mr-1 inline-block text-muted-foreground">▸</span>
                  {c.followed ? (
                    <>
                      <span aria-hidden="true">★ </span>
                      <span className="sr-only">Followed: </span>
                    </>
                  ) : null}
                  {c.label}
                </span>
                <span className="num shrink-0 text-[13px] text-muted-foreground">{c.items.length} line{c.items.length === 1 ? "" : "s"}</span>
              </summary>
              <ul className="mb-2 flex flex-col gap-2 pl-4">
                {c.items.map((item) => (
                  <li key={item.key} className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="min-w-0 truncate text-foreground">{item.start?.what ?? item.title}</span>
                    <span className="shrink-0 font-mono text-[12px] text-muted-foreground">{item.start?.line}</span>
                  </li>
                ))}
                {c.items[0]?.href ? (
                  <li>
                    <Link href={c.items[0].href} className={LINK}>Check trafficking</Link>
                  </li>
                ) : null}
              </ul>
            </details>
          ))}
        </div>
      ))}
    </div>
  )
}

const TIME = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Melbourne", hour: "numeric", minute: "2-digit" })

function MeetingsBody({ state, buckets }: { state: ReturnType<typeof useJson<MeetingsResponse>>; buckets: MeetingBuckets | null }) {
  if (state === "loading") return <Muted>Reading your calendar.</Muted>
  if (state === "error") return <Muted>Your calendar could not be read just now. Try again later.</Muted>
  if (state === null) return <Muted>Your list isn&apos;t switched on for you yet, so your calendar isn&apos;t shown here.</Muted>
  if (state.needs) {
    return (
      <Muted>
        Ava can&apos;t see your calendar yet.{" "}
        <a className="font-semibold text-foreground underline-offset-4 hover:underline" href={connectHref("calendar")}>
          Allow your calendar
        </a>{" "}
        (a Microsoft sign-in page), then come back here.
      </Muted>
    )
  }
  if (state.unavailable) return <Muted>{state.unavailable}</Muted>
  if (!buckets || countOf(buckets) === 0) return <Muted>No meetings in the next 5 working days.</Muted>
  const group = (title: string, items: MyMeeting[], withDay: boolean) =>
    items.length === 0 ? null : (
      <div className="flex flex-col gap-2">
        {title ? <p className={LABEL}>{title}</p> : null}
        <ul className="flex flex-col gap-3">
          {items.map((m) => (
            <li key={`${m.startsAt}:${m.title}`} className="flex items-baseline gap-3 text-sm">
              <span className="num w-24 shrink-0 text-[13px] text-muted-foreground">
                {withDay ? `${homeDayLabel(m.day).slice(0, 3)} ` : ""}
                {m.allDay ? "All day" : TIME.format(new Date(m.startsAt))}
              </span>
              <span className="min-w-0">
                {m.link ? (
                  <a href={m.link} target="_blank" rel="noreferrer" className="font-semibold text-foreground underline-offset-4 hover:underline">
                    {m.title}
                  </a>
                ) : (
                  <span className="font-semibold text-foreground">{m.title}</span>
                )}
                <span className="block truncate text-[13px] text-muted-foreground">
                  {[m.organizer, m.online ? "Online" : null].filter(Boolean).join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      {group("Today", buckets.today, false)}
      {group("This week", buckets.thisWeek, true)}
      {buckets.later.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold text-foreground">Next week ({buckets.later.length})</summary>
          {group("", buckets.later, true)}
        </details>
      ) : null}
    </div>
  )
}

function CampaignCard(props: {
  title: string
  state: Load<HomePlanRow[] | null>
  items: HomeCampaign[] | null
  when: (c: HomeCampaign) => string
  empty: string
  /** Live campaigns: a bar for how far through its dates the campaign is (time only, not spend). */
  elapsedOn?: string
}) {
  return (
    <Lane title={props.title} count={props.items ? props.items.length : null} link={{ href: "/mediaplans", label: "Campaigns" }} height="max-h-[28rem]">
      {props.state === "loading" ? (
        <Muted>Loading campaigns.</Muted>
      ) : props.state === "error" || !props.items ? (
        <Muted>Campaigns could not be loaded.</Muted>
      ) : props.items.length === 0 ? (
        <Muted>{props.empty}</Muted>
      ) : (
        <ul className="flex flex-col">
          {props.items.map((c) => (
            <li key={c.mba}>
              <Link href={c.href} className="flex min-h-11 items-baseline justify-between gap-3 rounded-md px-1 py-1.5 hover:bg-row-hover">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-foreground">{c.campaign}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{[c.client, c.status].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="num shrink-0 text-[13px] text-muted-foreground">{props.when(c)}</span>
              </Link>
              {props.elapsedOn ? <ElapsedBar share={campaignElapsed(c.start, c.end, props.elapsedOn)} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Lane>
  )
}
