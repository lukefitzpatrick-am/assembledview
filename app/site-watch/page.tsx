import Link from "next/link"
import { redirect } from "next/navigation"

import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { RozHeatMap } from "@/components/siteWatch/RozHeatMap"
import { RozMarkSeen } from "@/components/siteWatch/RozMarkSeen"
import { RozSites } from "@/components/siteWatch/RozSites"
import { EmptyState } from "@/components/ui/states"
import { StatusPill } from "@/components/ui/status-pill"
import { auth0 } from "@/lib/auth0"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import type { Tone } from "@/lib/design/status"
import { isFeatureOn } from "@/lib/features/server"
import { formatDateShort } from "@/lib/format/date"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"
import { describeChange } from "@/lib/siteWatch/describe"
import {
  ROZ_HEAT_DAYS_MAX,
  ROZ_PERIODS,
  type RozChangeRow,
  type RozPeriod,
  readRozClients,
  readRozHeat,
  readRozOverview,
} from "@/lib/siteWatch/store"

export const metadata = pageMetadata("/site-watch")
export const dynamic = "force-dynamic"

const SEVERITIES = ["critical", "high", "medium", "low"] as const
const SEVERITY_TONE: Record<string, Tone> = { critical: "critical", high: "attention", medium: "insight", low: "neutral" }
const RANK = (s: string) => SEVERITIES.indexOf(s as (typeof SEVERITIES)[number])

type Params = { low?: string; days?: string; seen?: string; site?: string; day?: string }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function periodOf(raw: string | undefined): RozPeriod {
  if (raw === "all") return null
  return ROZ_PERIODS.find((p) => p !== null && String(p) === raw) ?? 14
}

/** The page address with some filters changed; the heat map square is dropped unless given. */
function hrefWith(p: { days: RozPeriod; low: boolean; seen: boolean; site?: number; day?: string }): string {
  const q = new URLSearchParams()
  if (p.days !== 14) q.set("days", p.days === null ? "all" : String(p.days))
  if (p.low) q.set("low", "1")
  if (p.seen) q.set("seen", "1")
  if (p.site && p.day) {
    q.set("site", String(p.site))
    q.set("day", p.day)
  }
  const s = q.toString()
  return s ? `/site-watch?${s}` : "/site-watch"
}

/** Melbourne scan dates, oldest first, ending today. */
function lastDays(todayISO: string, n: number): string[] {
  const end = Date.parse(`${todayISO}T00:00:00Z`)
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10))
}

function seenText(c: RozChangeRow): string {
  const first = formatDateShort(c.firstSeen)
  const last = formatDateShort(c.lastSeen)
  if (c.scans <= 1 || first === last) return `Seen ${last}`
  return `Seen on ${c.scans} scans, ${first} to ${last}`
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "None"
  return typeof v === "string" ? v : JSON.stringify(v)
}

/**
 * Roz (Site Watch): what the daily client website scan found. Staff only
 * (admin). Q412: B's heat map on top, A's site cards below, each grouped
 * change in plain words with the technical detail behind a toggle, and Mark
 * seen (Q416). Switch site_watch off: says so instead of a 404. Scanned
 * content is plain text, rendered escaped by React, never as HTML.
 */
export default async function SiteWatchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const session = await auth0.getSession()
  if (!session?.user) redirect("/auth/login?returnTo=/site-watch")
  if (!getUserRoles(session.user).includes("admin")) redirect("/unauthorized")

  const header = (
    <PageHeader
      title="Roz"
      accent="keeps an eye on client websites"
      lede="Every tracked client website is scanned at 6am Melbourne time. Roz notes changes to titles, search settings, tracking tags, robots.txt, sitemaps and page copy, and keeps them all. A Critical change also emails the ops list."
    />
  )

  if (!(await isFeatureOn("site_watch"))) {
    return (
      <PageShell>
        {header}
        <EmptyState title="Roz is switched off" message="Nothing is being scanned. Ask the AssembledView team to turn on Roz (Site Watch)." />
      </PageShell>
    )
  }

  const params = await searchParams
  const days = periodOf(params.days)
  const low = params.low === "1"
  const seen = params.seen === "1"
  const squareSite = Number(params.site)
  const squareDay = /^\d{4}-\d{2}-\d{2}$/.test(params.day ?? "") ? params.day! : null
  const square = Number.isSafeInteger(squareSite) && squareSite > 0 && squareDay ? { site: squareSite, day: squareDay } : null

  const heatDays = lastDays(getMelbourneTodayISO(), Math.min(days ?? ROZ_HEAT_DAYS_MAX, ROZ_HEAT_DAYS_MAX))
  const db = getDb()
  const [{ sites, changes, counts }, clients, heat] = await Promise.all([
    readRozOverview(db, {
      includeLow: low || !!square,
      includeSeen: seen || !!square,
      days: square ? null : days,
      siteId: square?.site,
      day: square?.day,
    }),
    readRozClients(db),
    readRozHeat(db, heatDays[0]!),
  ])

  const bySite = new Map<number, RozChangeRow[]>()
  for (const c of changes) bySite.set(c.siteId, [...(bySite.get(c.siteId) ?? []), c])
  const cards = [...bySite.entries()].sort(
    ([, a], [, b]) => RANK(a[0]!.severity) - RANK(b[0]!.severity) || a[0]!.site.localeCompare(b[0]!.site),
  )
  const siteById = new Map(sites.map((s) => [s.id, s]))
  const quiet = sites.filter((s) => s.enabled && !bySite.has(s.id)).length
  const tracked = sites.filter((s) => s.enabled).length
  const squareSiteRow = square ? siteById.get(square.site) : undefined

  return (
    <PageShell>
      {header}

      <section aria-label="Summary" className="flex flex-wrap gap-3">
        {SEVERITIES.map((s) => (
          <div key={s} className="min-w-[9rem] rounded-lg border px-4 py-2">
            <StatusPill tone={SEVERITY_TONE[s]!} label={cap(s)} size="sm" />
            <div className="text-2xl font-semibold tabular-nums">{(counts[s] ?? 0).toLocaleString("en-AU")}</div>
            <div className="text-xs text-muted-foreground">not yet seen{s === "low" && !low ? ", hidden below" : ""}</div>
          </div>
        ))}
        <div className="min-w-[9rem] rounded-lg border px-4 py-2">
          <div className="text-sm">Sites</div>
          <div className="text-2xl font-semibold tabular-nums">{tracked}</div>
          <div className="text-xs text-muted-foreground">tracked{sites.length > tracked ? `, ${sites.length - tracked} off` : ""}</div>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Last {heatDays.length} days at a glance</h2>
        <RozHeatMap
          sites={sites}
          cells={heat}
          days={heatDays}
          hrefFor={(site, day) => hrefWith({ days, low, seen, site, day })}
        />
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">
            {square
              ? `${squareSiteRow?.clientName ?? squareSiteRow?.label ?? "Site"} on ${formatDateShort(square.day)}`
              : days === null
                ? "Every change Roz has kept"
                : `Changes in the last ${days} days`}
          </h2>
          <nav aria-label="Period and filters" className="flex flex-wrap items-center gap-3 text-sm">
            {square ? (
              <Link className="underline underline-offset-4" href={hrefWith({ days, low, seen })}>
                Back to every site
              </Link>
            ) : (
              <>
                {ROZ_PERIODS.map((p) => (
                  <Link
                    key={String(p)}
                    href={hrefWith({ days: p, low, seen })}
                    aria-current={p === days ? "page" : undefined}
                    className={p === days ? "font-semibold" : "underline underline-offset-4"}
                  >
                    {p === null ? "All" : `${p} days`}
                  </Link>
                ))}
                <Link className="underline underline-offset-4" href={hrefWith({ days, low: !low, seen })}>
                  {low ? "Hide low" : "Show low"}
                </Link>
                <Link className="underline underline-offset-4" href={hrefWith({ days, low, seen: !seen })}>
                  {seen ? "Hide seen" : "Show seen"}
                </Link>
              </>
            )}
          </nav>
        </div>
        <p className="text-sm text-muted-foreground">
          The same change on many pages or many days is one line, and so is a value that flips back and forth. Mark a line
          seen to hide it; it comes back if the change happens again.
        </p>

        {cards.length === 0 ? (
          <EmptyState title="Nothing to report" message="Roz found nothing new in this window." />
        ) : (
          cards.map(([siteId, list]) => {
            const site = siteById.get(siteId)
            const per = SEVERITIES.map((s) => [s, list.filter((c) => c.severity === s).length] as const).filter(([, n]) => n)
            return (
              <article key={siteId} id={`site-${siteId}`} className="rounded-lg border">
                <header className="flex flex-wrap items-center justify-between gap-2 rounded-t-lg bg-muted/40 px-4 py-2">
                  <div>
                    <h3 className="inline font-semibold">{site?.clientName ?? list[0]!.site}</h3>{" "}
                    <span className="break-all text-xs text-muted-foreground">{site?.baseUrl}</span>
                  </div>
                  <div className="flex gap-1">
                    {per.map(([s, n]) => (
                      <StatusPill key={s} tone={SEVERITY_TONE[s]!} label={`${n} ${cap(s)}`} size="sm" />
                    ))}
                  </div>
                </header>
                <ul>
                  {list.map((c) => {
                    const words = describeChange(c)
                    return (
                      <li key={`${c.field}|${c.severity}|${c.key}`} className="grid gap-x-4 gap-y-1 border-t px-4 py-3 md:grid-cols-[6rem_1fr_auto]">
                        <div>
                          <StatusPill tone={SEVERITY_TONE[c.severity] ?? "neutral"} label={cap(c.severity)} size="sm" />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <p>{words}</p>
                          <p className="text-xs text-muted-foreground">
                            {c.url === null ? "Whole site" : c.pages > 1 ? `On ${c.pages.toLocaleString("en-AU")} pages` : <span className="break-all">{c.url}</span>}
                            {". "}
                            {seenText(c)}.
                          </p>
                          <details className="text-xs">
                            <summary className="cursor-pointer text-muted-foreground">Technical detail</summary>
                            <dl className="mt-1 grid grid-cols-[6rem_1fr] gap-x-2 gap-y-0.5 break-words">
                              <dt className="text-muted-foreground">Field</dt>
                              <dd>
                                {c.field} ({c.category})
                              </dd>
                              {c.before !== null && c.before !== undefined ? (
                                <>
                                  <dt className="text-muted-foreground">Before</dt>
                                  <dd className="break-all">{show(c.before)}</dd>
                                </>
                              ) : null}
                              {c.after !== null && c.after !== undefined ? (
                                <>
                                  <dt className="text-muted-foreground">After</dt>
                                  <dd className="break-all">{show(c.after)}</dd>
                                </>
                              ) : null}
                              {c.diff?.lines?.length ? (
                                <>
                                  <dt className="text-muted-foreground">Lines</dt>
                                  <dd className="whitespace-pre-wrap font-mono">{c.diff.lines.join("\n")}</dd>
                                </>
                              ) : null}
                              {c.pages > 1 ? (
                                <>
                                  <dt className="text-muted-foreground">Pages</dt>
                                  <dd className="break-all">
                                    {c.pageList.join(", ")}
                                    {c.pages > c.pageList.length ? ` and ${c.pages - c.pageList.length} more` : ""}
                                  </dd>
                                </>
                              ) : null}
                            </dl>
                          </details>
                        </div>
                        <div className="text-xs">
                          {c.seen ? (
                            <span className="text-muted-foreground">
                              Seen by {c.seenBy ?? "staff"}
                              {c.seenAt ? ` on ${formatDateShort(c.seenAt)}` : ""}
                            </span>
                          ) : (
                            <RozMarkSeen
                              label={words}
                              group={{ siteId: c.siteId, category: c.category, field: c.field, severity: c.severity, key: c.key, upTo: c.lastSeen }}
                            />
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </article>
            )
          })
        )}
        {!square && quiet > 0 ? (
          <p className="text-sm text-muted-foreground">
            {quiet} tracked site{quiet === 1 ? "" : "s"} with nothing to report.
          </p>
        ) : null}
      </section>

      <RozSites sites={sites} clients={clients} />
    </PageShell>
  )
}
