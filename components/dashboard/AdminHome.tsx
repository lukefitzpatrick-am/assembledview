"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { Row, Status, useMyList } from "@/components/ava/MyListPanel"
import { PageHeader } from "@/components/layout/PageHeader"
import { greetingFirstName, melbourneDayPart } from "@/components/layout/pageTitleCopy"
import { lineDeepDiveHref } from "@/lib/pacing/lines/lineDeepDive"
import { useLineActions } from "@/components/pacing/lines/useLineActions"
import { Button } from "@/components/ui/button"
import { useAuthContext } from "@/contexts/AuthContext"
import type { MyListBuckets, MyListItem } from "@/lib/ava/inbox/myList"
import type { MyList } from "@/lib/ava/inbox/myListRead"
import { clearAssistantContext, openAvaChat, setAssistantContext } from "@/lib/assistantBridge"
import { plannedBarsFromClientMonths, type HomeMonthBar } from "@/lib/dashboard/homeBrief"
import { groupStarts, homeBrief, homeDayLabel, plannedThisMonth, splitLanes, summarisePacing, type BriefPart, type HomePacing, type StartDay } from "@/lib/dashboard/homeLanes"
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

/** Fetch JSON once; `null` for 204 and 404 (not built yet, or switched off). */
function useJson<T>(url: string): Load<T | null> {
  const [state, setState] = useState<Load<T | null>>("loading")
  useEffect(() => {
    const stop = new AbortController()
    fetch(url, { credentials: "include", signal: stop.signal })
      .then(async (r) => setState(r.status === 204 || r.status === 404 ? null : r.ok ? ((await r.json()) as T) : "error"))
      .catch(() => {
        if (!stop.signal.aborted) setState("error")
      })
    return () => stop.abort()
  }, [url])
  return state
}

/**
 * Admin home (option 6, 9 Dec): a short brief and the numbers on top, then
 * Tasks, Meetings and Activity starting as three lanes of equal height from
 * My list. Each card in a row is the same height; a long lane scrolls inside
 * itself.
 */
export function AdminHome() {
  const router = useRouter()
  const { user } = useAuthContext()
  const today = getMelbourneTodayISO()
  const my = useMyList()
  const months = useJson<{ data?: unknown }>("/api/dashboard/global-monthly-client-spend")
  const priorities = useJson<unknown>("/api/ava/my-priorities")
  const linesRaw = useJson<PacingLinesResponse>("/api/pacing/lines?stored=1")
  const pacingState: PacingState = useMemo(
    () => (linesRaw === "loading" || linesRaw === "error" ? linesRaw : linesRaw === null ? "building" : { data: linesRaw }),
    [linesRaw],
  )
  const viewDay = typeof pacingState === "object" ? pacingState.data.asOfDate : ""
  const actions = useLineActions(true, viewDay)

  const pacing: HomePacing | null = useMemo(
    () => (typeof pacingState === "object" ? summarisePacing(pacingState.data.lines, pacingState.data.countToDate, actions.marks, viewDay) : null),
    [pacingState, actions.marks, viewDay],
  )
  const list = typeof my.list === "object" ? my.list : null
  const lanes = useMemo(() => (list ? splitLanes(list.buckets) : null), [list])
  const startDays = useMemo(
    () => (lanes ? groupStarts([...lanes.starts.today, ...lanes.starts.thisWeek, ...lanes.starts.later]) : []),
    [lanes],
  )
  const brief = useMemo(
    () =>
      homeBrief({
        pacing,
        overdue: lanes ? [...lanes.tasks.today, ...lanes.meetings.today].filter((i) => i.overdue) : [],
        meetingsToday: lanes ? lanes.meetings.today.filter((i) => !i.overdue).length : 0,
        startDays,
        lineHref: lineDeepDiveHref,
      }),
    [pacing, lanes, startDays],
  )
  const bars = months !== "loading" && months !== "error" && months ? plannedBarsFromClientMonths(Array.isArray(months.data) ? months.data : [], today) : null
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
        pageText: { title: `${title} ${firstName}.`, headings: [`${title} ${firstName}.`, "Tasks", "Meetings", "Activity starting"], breadcrumbs: ["Home"] },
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
        lede={`${homeDayLabel(today)}. The short story and the numbers up top, your day in three lanes below.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-9" onClick={() => openAvaChat({ message: "What should I do today?" })}>
              Ask Ava
            </Button>
            <Button type="button" className="h-9 whitespace-nowrap" onClick={() => router.push("/mediaplans/create")}>
              Create Media Plan
            </Button>
          </div>
        }
      />

      {/* Top row: every card stretches to the row's height. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section aria-labelledby="home-brief" className={`${CARD} flex flex-col gap-3 lg:col-span-7`}>
          <h2 id="home-brief" className={LABEL}>Today in brief</h2>
          {pacingState === "loading" || my.list === "loading" ? (
            <p className="text-sm text-muted-foreground">Reading your day.</p>
          ) : brief.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to flag yet. Your tasks and line starts appear below as they come in.</p>
          ) : (
            <div className="flex flex-col gap-2 text-[15px] leading-relaxed text-foreground">
              {brief.map((sentence, i) => (
                <p key={i}>{sentence.map((part, j) => <BriefBit key={j} part={part} />)}</p>
              ))}
            </div>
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
          <PacingBox state={pacingState} pacing={pacing} />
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

      {/* Lanes: the same height on wide screens; a long lane scrolls inside. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Lane title="Tasks" count={lanes ? countOf(lanes.tasks) : null} link={{ href: "/tasks", label: "Open Tasks" }}>
          <LaneBody my={my.list} list={list} buckets={lanes?.tasks} empty="No tasks due in the next two weeks." onChanged={my.load} />
        </Lane>
        <Lane title="Meetings" count={lanes ? countOf(lanes.meetings) : null} link={{ href: "/tasks?tab=inbox", label: "Tasks inbox" }}>
          <LaneBody my={my.list} list={list} buckets={lanes?.meetings} empty="No meetings to prepare for." onChanged={my.load} />
        </Lane>
        <Lane title="Activity starting" count={lanes ? countOf(lanes.starts) : null} link={{ href: "/mediaplans", label: "Campaigns" }}>
          {list ? <StartsBody days={startDays} /> : <LaneBody my={my.list} list={null} empty="" onChanged={my.load} />}
        </Lane>
      </div>

      <nav aria-label="More" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
        <span>Also:</span>
        <Link href="/mediaplans" className={LINK}>All campaigns</Link>
        <Link href="/finance/investment" className={LINK}>Planned spend by month</Link>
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
    <>
      <p className="num text-2xl font-bold text-foreground">{formatMoneyCompact(now.planned, { millionScale: "home-spend" })}</p>
      <Muted>
        {changePct === null || !before ? "From published plans" : `${changePct >= 0 ? "Up" : "Down"} ${Math.abs(changePct)}% on ${before.month}`}
      </Muted>
    </>
  )
}

function PacingBox({ state, pacing }: { state: PacingState; pacing: HomePacing | null }) {
  const c = pacing?.counts
  const amber = c ? c.behind + c.ahead + c.kpi_off : 0
  const coral = c ? c.over_pacing + c.no_delivery : 0
  const onTrack = pacing ? Math.max(0, pacing.inFlight - amber - coral) : 0
  return (
    <Link href="/pacing" className={`${CARD} flex flex-col gap-2 outline-none ring-offset-background hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring sm:col-span-2`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className={LABEL}>Pacing, all live lines</span>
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

const countOf = (b: MyListBuckets) => b.today.length + b.thisWeek.length + b.later.length

function Lane({ title, count, link, children }: { title: string; count: number | null; link: { href: string; label: string }; children: ReactNode }) {
  return (
    <section aria-label={title} className={`${CARD} flex max-h-[32rem] flex-col gap-3 lg:h-[36rem] lg:max-h-none`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-base font-bold text-foreground">
          {title}
          {count !== null ? <span className="num rounded-pill bg-muted px-2 text-xs font-semibold text-muted-foreground">{count}</span> : null}
        </h2>
        <Link href={link.href} className={LINK}>{link.label}</Link>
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
