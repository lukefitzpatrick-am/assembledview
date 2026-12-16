"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { Search, Star } from "lucide-react"
import { ClientMark } from "@/components/brand/EntityMark"
import { CounterTile } from "@/components/layout/CounterTile"
import { PageHeader } from "@/components/layout/PageHeader"
import { Input } from "@/components/ui/input"
import { CSVExportButton } from "@/components/ui/csv-export-button"
import { SortableTableHeader, type SortDirection } from "@/components/ui/sortable-table-header"
import { StatusPill } from "@/components/ui/status-pill"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { StartSetupDialog } from "@/components/client-hub/StartSetupDialog"
import { WebSearchListBadge } from "@/components/dashboard/WebSearchHubLink"
import type { Tone } from "@/lib/design/status"
import { formatDateShort } from "@/lib/format/date"
import { formatMoney, formatMoneyCompact } from "@/lib/format/money"
import {
  CLIENT_STATUS_LABEL,
  STARTING_WITHIN_DAYS,
  clientListStatus,
  rowMatchesClientCounter,
  type ClientCounterId,
  type ClientListRow,
  type ClientListStatus,
} from "@/lib/clients/hubList"
import { matchTextAny } from "@/lib/search/matchText"
import type { ClientHubSummary } from "@/lib/types/dashboard"
import type { WebReportAdminStatus } from "@/lib/webReport/admin/status"

type ClientSortKey = "clientName" | "liveCampaigns" | "nextStart" | "totalSpend" | "overdue"

const STATUS_TONE: Record<ClientListStatus, Tone> = {
  setting_up: "attention",
  live: "action",
  between: "neutral",
  quiet: "cancelled",
  archived: "cancelled",
}

const hubHref = (slug: string) => `/client/${encodeURIComponent(slug)}`

export function ClientHubPageClient({
  summaries,
  webStatuses = null,
  settingUpIds = [],
  overdueByClientId = null,
  teamClientCodes = null,
  followingIds = null,
  starredIds = null,
  today,
}: {
  summaries: ClientHubSummary[]
  /** Web & search status by lower-case slug. Null when the batch read failed (badges hidden). */
  webStatuses?: Record<string, WebReportAdminStatus> | null
  /** CC1: ids of clients still being onboarded (empty before SQL 0168). */
  settingUpIds?: number[]
  /** Overdue invoice counts by client id; null when the read failed or the viewer is not an admin. */
  overdueByClientId?: Record<number, number> | null
  /** Lower client codes with an active Team link; null when the read failed. */
  teamClientCodes?: string[] | null
  /** Client ids the viewer follows or owns campaigns for; null when the read failed. */
  followingIds?: number[] | null
  /** Clients the viewer starred (0176); null before the table exists, when stars cannot be pressed. */
  starredIds?: number[] | null
  /** Melbourne today, YYYY-MM-DD. */
  today: string
}) {
  const router = useRouter()
  const [search, setSearch] = useState("")
  const [counter, setCounter] = useState<ClientCounterId>("all")
  const [sortKey, setSortKey] = useState<ClientSortKey>("clientName")
  const [sortDir, setSortDir] = useState<Exclude<SortDirection, null>>("asc")
  const [starred, setStarred] = useState(() => new Set(starredIds ?? []))
  const [starError, setStarError] = useState<string | null>(null)
  const viaCampaigns = useMemo(() => new Set(followingIds ?? []), [followingIds])

  /** Star or unstar at once; put it back and say so if the save fails. */
  const toggleStar = async (id: number, name: string) => {
    const on = !starred.has(id)
    const flip = (value: boolean) =>
      setStarred((prev) => {
        const next = new Set(prev)
        if (value) next.add(id)
        else next.delete(id)
        return next
      })
    flip(on)
    setStarError(null)
    try {
      const res = await fetch(`/api/clients/${id}/follow`, { method: on ? "PUT" : "DELETE" })
      if (!res.ok) throw new Error(String(res.status))
    } catch {
      flip(!on)
      setStarError(`Could not ${on ? "star" : "unstar"} ${name}. Try again.`)
    }
  }

  const allRows = useMemo<ClientListRow[]>(() => {
    const settingUp = new Set(settingUpIds)
    const teams = teamClientCodes ? new Set(teamClientCodes) : null
    return summaries.map((s) => ({
      ...s,
      status: clientListStatus(s, settingUp.has(s.id)),
      overdue: overdueByClientId ? (overdueByClientId[s.id] ?? 0) : null,
      teamLinked: teams && s.clientCode ? teams.has(s.clientCode) : null,
      following: viaCampaigns.has(s.id) || starred.has(s.id),
    }))
  }, [summaries, settingUpIds, overdueByClientId, teamClientCodes, viaCampaigns, starred])

  const counts = useMemo(() => {
    const count = (id: ClientCounterId) => allRows.filter((r) => rowMatchesClientCounter(r, id, today)).length
    const active = allRows.filter((r) => r.status !== "archived")
    return {
      all: active.length,
      archived: allRows.length - active.length,
      following: count("following"),
      live: count("live"),
      settingUp: count("setting_up"),
      starting: count("starting"),
      overdue: count("overdue"),
      overdueInvoices: allRows.reduce((n, r) => n + (r.overdue ?? 0), 0),
      noTeam: count("no_team"),
      liveCampaigns: allRows.reduce((n, r) => n + r.liveCampaigns, 0),
      spend: active.reduce((n, r) => n + r.totalSpend, 0),
    }
  }, [allRows, today])

  const pickCounter = (id: ClientCounterId) => setCounter((c) => (c === id ? "all" : id))

  const rows = useMemo(() => {
    const q = search.trim()
    const out = allRows.filter(
      // A search on All also finds archived clients (Q710).
      (r) => (rowMatchesClientCounter(r, counter, today) || (q !== "" && counter === "all")) && (!q || matchTextAny([r.clientName, r.slug, r.clientCode ?? ""], q)),
    )
    const mult = sortDir === "asc" ? 1 : -1
    const byName = (a: ClientListRow, b: ClientListRow) => a.clientName.localeCompare(b.clientName, undefined, { sensitivity: "base" })
    out.sort((a, b) => {
      let cmp = 0
      if (sortKey === "liveCampaigns") cmp = a.liveCampaigns - b.liveCampaigns
      else if (sortKey === "totalSpend") cmp = a.totalSpend - b.totalSpend
      else if (sortKey === "overdue") cmp = (a.overdue ?? 0) - (b.overdue ?? 0)
      else if (sortKey === "nextStart") {
        // Clients with no next start sort last either way.
        if (!a.nextStart || !b.nextStart) return a.nextStart ? -1 : b.nextStart ? 1 : byName(a, b)
        cmp = a.nextStart.localeCompare(b.nextStart)
      }
      return cmp !== 0 ? mult * cmp : byName(a, b)
    })
    return out
  }, [allRows, counter, search, sortKey, sortDir, today])

  const toggleSort = (key: ClientSortKey) => {
    if (sortKey !== key) {
      setSortKey(key)
      setSortDir(key === "clientName" || key === "nextStart" ? "asc" : "desc")
    } else {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"))
    }
  }

  const sortHeader = (label: string, key: ClientSortKey, align?: "right") => (
    <SortableTableHeader label={label} direction={sortKey === key ? sortDir : null} onToggle={() => toggleSort(key)} align={align} />
  )

  const csvHeaders = {
    clientName: "Client",
    clientCode: "Code",
    status: "Status",
    liveCampaigns: "Live campaigns",
    nextStart: "Next start",
    totalSpend: "Media this FY",
    overdue: "Overdue invoices",
    team: "Microsoft 365",
  }
  const csvData = rows.map((r) => ({
    clientName: r.clientName,
    clientCode: r.clientCode ?? "",
    status: CLIENT_STATUS_LABEL[r.status],
    liveCampaigns: r.liveCampaigns,
    nextStart: r.nextStart ?? "",
    totalSpend: Math.round(r.totalSpend),
    overdue: r.overdue ?? "",
    team: r.teamLinked == null ? "" : r.teamLinked ? "Linked" : "Not linked",
  }))

  const showSearchQuery = Boolean(search.trim())
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  return (
    <div className="w-full space-y-6 px-4 py-6 md:px-6">
      <PageHeader
        title="Clients"
        lede="Who we work for, what is live and what needs a hand. Media this financial year comes from published plans, ex GST."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StartSetupDialog triggerLabel="Start client set-up" />
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8" role="group" aria-label="Filter clients">
        <CounterTile label="All clients" count={counts.all} detail={`${formatMoneyCompact(counts.spend)} this FY`} pressed={counter === "all"} onClick={() => setCounter("all")} />
        <CounterTile
          label="Following"
          count={followingIds || starredIds ? counts.following : null}
          detail={followingIds || starredIds ? "starred or your campaigns" : "not available"}
          pressed={counter === "following"}
          onClick={() => pickCounter("following")}
        />
        <CounterTile
          label="Live now"
          count={counts.live}
          detail={plural(counts.liveCampaigns, "live campaign", "live campaigns")}
          pressed={counter === "live"}
          onClick={() => pickCounter("live")}
        />
        <CounterTile label="Setting up" count={counts.settingUp} detail="new clients" pressed={counter === "setting_up"} onClick={() => pickCounter("setting_up")} />
        <CounterTile
          label={`Starting in ${STARTING_WITHIN_DAYS} days`}
          count={counts.starting}
          detail="next campaign starts"
          pressed={counter === "starting"}
          onClick={() => pickCounter("starting")}
        />
        <CounterTile
          label="Invoices overdue"
          count={overdueByClientId ? counts.overdue : null}
          detail={overdueByClientId ? plural(counts.overdueInvoices, "invoice", "invoices") : "not available"}
          pressed={counter === "overdue"}
          onClick={() => pickCounter("overdue")}
        />
        <CounterTile
          label="No Team linked"
          count={teamClientCodes ? counts.noTeam : null}
          detail={teamClientCodes ? "Microsoft 365" : "not available"}
          pressed={counter === "no_team"}
          onClick={() => pickCounter("no_team")}
        />
        <CounterTile label="Archived" count={counts.archived} detail="out of the lists" pressed={counter === "archived"} onClick={() => pickCounter("archived")} />
      </div>

      <section className="space-y-3 rounded-card border border-border bg-card p-4" aria-label="Clients">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input className="h-9 pl-8" placeholder="Search clients" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search clients by name, slug or code" />
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {rows.length.toLocaleString("en-AU")} of {counts.all.toLocaleString("en-AU")} clients
          </p>
          {starError ? (
            <p role="alert" className="text-sm text-tone-critical-fg">
              {starError}
            </p>
          ) : null}
          <div className="ml-auto">
            <CSVExportButton data={csvData} filename="clients.csv" headers={csvHeaders} buttonText="Download CSV" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8 px-2">
                  <span className="sr-only">Following</span>
                </TableHead>
                {sortHeader("Client", "clientName")}
                <TableHead>Status</TableHead>
                {sortHeader("Live campaigns", "liveCampaigns", "right")}
                {sortHeader("Next start", "nextStart")}
                {sortHeader("Media this FY", "totalSpend", "right")}
                {sortHeader("Invoices", "overdue", "right")}
                <TableHead>Microsoft 365</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                    {summaries.length === 0
                      ? "Could not load clients or the list is empty."
                      : showSearchQuery
                        ? "No clients match your search."
                        : "No clients match this counter."}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={`${row.id}-${row.slug}`} className="cursor-pointer" onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a, button")) return
                      router.push(hubHref(row.slug))
                    }}>
                    <TableCell className="px-2">
                      {starredIds === null || (viaCampaigns.has(row.id) && !starred.has(row.id)) ? (
                        // Before 0176, or a client that is yours through its campaigns: shown, not pressable.
                        row.following ? (
                          <span title={starredIds === null ? "Following" : "Yours through your campaigns"}>
                            <Star className="h-4 w-4 fill-current text-tone-attention-fg" aria-label={`Following ${row.clientName}, through your campaigns`} />
                          </span>
                        ) : null
                      ) : (
                        <button
                          type="button"
                          aria-pressed={starred.has(row.id)}
                          aria-label={`Star ${row.clientName}`}
                          title={starred.has(row.id) ? "Unstar" : "Star a client you work on"}
                          onClick={() => void toggleStar(row.id, row.clientName)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Star className={cn("h-4 w-4", starred.has(row.id) ? "fill-current text-tone-attention-fg" : "text-muted-foreground")} aria-hidden />
                        </button>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <ClientMark name={row.clientName} colour={row.brandColour} size="md" />
                        <div className="min-w-0">
                          <Link href={hubHref(row.slug)} className="font-semibold hover:underline">
                            {row.clientName}
                          </Link>
                          {row.clientCode ? <p className="text-xs text-muted-foreground">{row.clientCode}</p> : null}
                          <WebSearchListBadge slug={row.slug} status={webStatuses?.[row.slug.trim().toLowerCase()] ?? null} />
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusPill tone={STATUS_TONE[row.status]} size="sm" label={CLIENT_STATUS_LABEL[row.status]} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.liveCampaigns || "—"}</TableCell>
                    <TableCell className="tabular-nums">{row.nextStart ? formatDateShort(row.nextStart) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.totalSpend ? formatMoney(row.totalSpend, { decimals: 0 }) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.overdue == null ? "—" : row.overdue > 0 ? <span className="font-medium text-tone-critical-fg">{row.overdue} overdue</span> : "None overdue"}
                    </TableCell>
                    <TableCell>
                      {row.teamLinked == null ? (
                        "—"
                      ) : row.teamLinked ? (
                        "Linked"
                      ) : (
                        <Link href={hubHref(row.slug)} className="text-sm underline">
                          Link to Teams
                        </Link>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}
