import Link from "next/link"
import { redirect } from "next/navigation"

import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { RozReviewTable, type RozStripDay } from "@/components/siteWatch/RozReviewTable"
import { RozSites } from "@/components/siteWatch/RozSites"
import { EmptyState } from "@/components/ui/states"
import { auth0 } from "@/lib/auth0"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { formatDateShort } from "@/lib/format/date"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"
import { ROZ_PERIODS, type RozPeriod, readRozClients, readRozHeat, readRozOverview } from "@/lib/siteWatch/store"
import { cn } from "@/lib/utils"

export const metadata = pageMetadata("/site-watch")
export const dynamic = "force-dynamic"

type Tab = "review" | "seen" | "sites"
type Params = { tab?: string; low?: string; days?: string; site?: string; day?: string }
type View = { tab: Tab; days: RozPeriod; low: boolean; site?: number; day?: string }

/** Days in each site's strip in the table. */
const STRIP_DAYS = 14

function periodOf(raw: string | undefined): RozPeriod {
  if (raw === "all") return null
  return ROZ_PERIODS.find((p) => p !== null && String(p) === raw) ?? 14
}

function hrefOf(v: View): string {
  const q = new URLSearchParams()
  if (v.tab !== "review") q.set("tab", v.tab)
  if (v.days !== 14) q.set("days", v.days === null ? "all" : String(v.days))
  if (v.low) q.set("low", "1")
  if (v.site && v.day) {
    q.set("site", String(v.site))
    q.set("day", v.day)
  }
  const s = q.toString()
  return s ? `/site-watch?${s}` : "/site-watch"
}

/** Melbourne scan dates, oldest first, ending today. */
function lastDays(todayISO: string, n: number): string[] {
  const end = Date.parse(`${todayISO}T00:00:00Z`)
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10))
}

/** A segmented control made of links: the current choice is filled, the rest are quiet buttons. */
function Segmented({ label, items }: { label: string; items: { text: string; href: string; on: boolean }[] }) {
  return (
    <nav aria-label={label} className="inline-flex rounded-input border bg-card p-0.5">
      {items.map((it) => (
        <Link
          key={it.text}
          href={it.href}
          aria-current={it.on ? "true" : undefined}
          className={cn(
            "rounded-[10px] px-3 py-1.5 text-sm font-semibold",
            it.on ? "bg-action text-action-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          {it.text}
        </Link>
      ))}
    </nav>
  )
}

/**
 * Roz (Site Watch), Q417 option 1: tabs To review, Seen and Sites. The
 * review tabs are one table of grouped changes in a panel, in plain words,
 * with a 14-day strip per site (a square opens that site on that day),
 * Mark seen with Undo and the keyboard (Q418), and Open the page and Copy
 * for the client in each row's detail (Q419). Staff only (admin). Switch
 * site_watch off: says so instead of a 404. Scanned content is rendered
 * escaped by React, never as HTML.
 */
export default async function SiteWatchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const session = await auth0.getSession()
  if (!session?.user) redirect("/auth/login?returnTo=/site-watch")
  if (!getUserRoles(session.user).includes("admin")) redirect("/unauthorized")

  if (!(await isFeatureOn("site_watch"))) {
    return (
      <PageShell>
        <PageHeader title="Roz" accent="keeps an eye on client websites" />
        <EmptyState title="Roz is switched off" message="Nothing is being scanned. Ask the AssembledView team to turn on Roz (Site Watch)." />
      </PageShell>
    )
  }

  const params = await searchParams
  const tab: Tab = params.tab === "seen" || params.tab === "sites" ? params.tab : "review"
  const days = periodOf(params.days)
  const low = params.low === "1"
  const squareSite = Number(params.site)
  const squareDay = /^\d{4}-\d{2}-\d{2}$/.test(params.day ?? "") ? params.day! : null
  const square = tab !== "sites" && Number.isSafeInteger(squareSite) && squareSite > 0 && squareDay ? { site: squareSite, day: squareDay } : null
  const view: View = { tab, days, low, site: square?.site, day: square?.day }

  const stripDays = lastDays(getMelbourneTodayISO(), STRIP_DAYS)
  const db = getDb()
  const [{ sites, changes }, clients, heat] = await Promise.all([
    readRozOverview(db, {
      includeLow: low || !!square,
      includeSeen: true,
      days: square ? null : days,
      siteId: square?.site,
      day: square?.day,
    }),
    readRozClients(db),
    readRozHeat(db, stripDays[0]!),
  ])

  const toReview = changes.filter((c) => !c.seen)
  const seen = changes.filter((c) => c.seen)
  const tracked = sites.filter((s) => s.enabled).length
  const siteNames = Object.fromEntries(sites.map((s) => [s.id, s.clientName ?? s.label]))
  const openChanges: Record<number, number> = {}
  for (const c of toReview) openChanges[c.siteId] = (openChanges[c.siteId] ?? 0) + 1
  const cells = new Map(heat.map((h) => [`${h.siteId}|${h.day}`, h]))
  const strips: Record<number, RozStripDay[]> = {}
  for (const s of sites) {
    strips[s.id] = stripDays.map((d) => {
      const h = cells.get(`${s.id}|${d}`)
      return { day: d, worst: h?.worst ?? null, changes: h?.changes ?? 0, href: hrefOf({ ...view, tab: tab === "seen" ? "seen" : "review", site: s.id, day: d }) }
    })
  }
  const lastScan = sites.map((s) => s.scanDate).filter((d): d is string => !!d).sort().at(-1)

  const tabs: { id: Tab; text: string; count: number }[] = [
    { id: "review", text: "To review", count: toReview.length },
    { id: "seen", text: "Seen", count: seen.length },
    { id: "sites", text: "What Roz tracks", count: tracked },
  ]

  return (
    <PageShell>
      <PageHeader
        title="Roz"
        accent="keeps an eye on client websites"
        lede={`Scanned every morning at 6am Melbourne time. ${tracked} sites tracked.${lastScan ? ` Latest scan ${formatDateShort(lastScan)}.` : ""} A Critical change also emails the ops list.`}
      />

      <nav aria-label="Roz sections" className="flex gap-1 border-b">
        {tabs.map((t) => (
          <Link
            key={t.id}
            href={hrefOf({ tab: t.id, days, low })}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn(
              "-mb-px border-b-[3px] px-4 py-2.5 text-sm font-semibold",
              t.id === tab ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.text}
            <span className="ml-2 rounded-pill bg-muted px-2 py-0.5 text-xs tabular-nums">{t.count.toLocaleString("en-AU")}</span>
          </Link>
        ))}
      </nav>

      {tab === "sites" ? (
        <RozSites sites={sites} clients={clients} openChanges={openChanges} />
      ) : (
        <section className="overflow-hidden rounded-frame border bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
            {square ? (
              <>
                <h2 className="mr-auto text-base font-semibold">
                  {siteNames[square.site] ?? "Site"} on {formatDateShort(square.day)}
                </h2>
                <Link
                  href={hrefOf({ tab, days, low })}
                  className="inline-flex h-9 items-center rounded-input border bg-card px-4 text-sm font-semibold hover:bg-muted"
                >
                  Back to every site
                </Link>
              </>
            ) : (
              <>
                <Segmented
                  label="Period"
                  items={ROZ_PERIODS.map((p) => ({ text: p === null ? "All" : `${p} days`, href: hrefOf({ ...view, days: p }), on: p === days }))}
                />
                <span className="mr-auto" />
                <Segmented
                  label="Low changes"
                  items={[
                    { text: "Hide low", href: hrefOf({ ...view, low: false }), on: !low },
                    { text: "Show low", href: hrefOf({ ...view, low: true }), on: low },
                  ]}
                />
              </>
            )}
          </div>
          <RozReviewTable rows={tab === "seen" ? seen : toReview} siteNames={siteNames} strips={strips} mode={tab === "seen" ? "seen" : "review"} />
        </section>
      )}
    </PageShell>
  )
}
