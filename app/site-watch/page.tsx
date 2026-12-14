import Link from "next/link"
import { redirect } from "next/navigation"

import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { EmptyState } from "@/components/ui/states"
import { StatusPill } from "@/components/ui/status-pill"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { auth0 } from "@/lib/auth0"
import type { Tone } from "@/lib/design/status"
import { isFeatureOn } from "@/lib/features/server"
import { formatDateShort } from "@/lib/format/date"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"
import { ROZ_CHANGE_DAYS, readRozOverview } from "@/lib/siteWatch/store"

export const metadata = pageMetadata("/site-watch")
export const dynamic = "force-dynamic"

const SEVERITY_TONE: Record<string, Tone> = { critical: "critical", high: "attention", medium: "insight", low: "neutral" }
const RUN_TONE: Record<string, Tone> = { done: "outcome", running: "action", queued: "neutral", failed: "critical" }

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Roz (Site Watch): what the daily client website scan found. Staff only
 * (admin), read only. Switch site_watch off: says so instead of a 404, so
 * the sidebar entry always explains itself. Scanned page content is plain
 * text, rendered escaped by React, never as HTML.
 */
export default async function SiteWatchPage({ searchParams }: { searchParams: Promise<{ low?: string }> }) {
  const session = await auth0.getSession()
  if (!session?.user) redirect("/auth/login?returnTo=/site-watch")
  if (!getUserRoles(session.user).includes("admin")) redirect("/unauthorized")

  const header = (
    <PageHeader
      title="Roz"
      accent="keeps an eye on client websites"
      lede="Every client website is scanned at 6am Melbourne time. Changes to titles, canonicals, tracking tags, robots.txt, sitemaps and key page copy are listed here. A Critical change also emails the ops list."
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

  const includeLow = (await searchParams).low === "1"
  const { sites, changes, counts } = await readRozOverview(getDb(), includeLow)
  const countLine = ["critical", "high", "medium", "low"].map((s) => `${(counts[s] ?? 0).toLocaleString("en-AU")} ${s}`).join(", ")

  return (
    <PageShell>
      {header}

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold">Changes in the last {ROZ_CHANGE_DAYS} days</h2>
          <Link className="text-sm underline underline-offset-4" href={includeLow ? "/site-watch" : "/site-watch?low=1"}>
            {includeLow ? "Hide low changes" : "Show low changes too"}
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">
          {countLine}. One change seen on many pages in a scan is one row. Most serious first, then newest.
        </p>
        {changes.length === 0 ? (
          <EmptyState title="No changes" message="Roz found nothing to report in this window." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Severity</TableHead>
                <TableHead>Site</TableHead>
                <TableHead>What changed</TableHead>
                <TableHead>Page</TableHead>
                <TableHead>Before</TableHead>
                <TableHead>After</TableHead>
                <TableHead>Seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {changes.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <StatusPill tone={SEVERITY_TONE[c.severity] ?? "neutral"} label={cap(c.severity)} size="sm" />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{c.site}</TableCell>
                  <TableCell>
                    {c.field} <span className="text-muted-foreground">({c.category})</span>
                  </TableCell>
                  <TableCell className="max-w-[18rem] break-all text-xs">
                    {c.url ?? "Whole site"}
                    {c.pages > 1 ? <span className="text-muted-foreground"> and {c.pages - 1} more pages</span> : null}
                  </TableCell>
                  <TableCell className="max-w-[16rem] break-words text-xs">{c.before ?? "None"}</TableCell>
                  <TableCell className="max-w-[16rem] break-words text-xs">{c.after ?? "None"}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatDateShort(c.detectedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Sites ({sites.length})</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead>Website</TableHead>
              <TableHead>Last scan</TableHead>
              <TableHead className="text-right">Pages checked</TableHead>
              <TableHead className="text-right">Changed</TableHead>
              <TableHead className="text-right">Failed</TableHead>
              <TableHead>Notes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sites.map((s) => (
              <TableRow key={s.id}>
                <TableCell>{s.clientName ?? s.label}</TableCell>
                <TableCell className="break-all text-xs">{s.baseUrl}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {s.status ? (
                    <StatusPill tone={RUN_TONE[s.status] ?? "neutral"} label={`${cap(s.status)} ${formatDateShort(s.scanDate)}`} size="sm" />
                  ) : (
                    "Not scanned yet"
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{s.pagesChecked ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{s.pagesChanged ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{s.pagesFailed ?? "—"}</TableCell>
                <TableCell className="text-xs">
                  {[
                    s.enabled ? null : "Paused",
                    s.flags?.includes("blocked") ? "Blocked by bot protection" : null,
                    s.flags?.includes("thin_html") ? "Page is built in the browser, so little text to read" : null,
                    s.error,
                  ]
                    .filter(Boolean)
                    .join(". ")}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </PageShell>
  )
}
