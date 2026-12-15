"use client"

import { useState, useEffect, useMemo } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Search, X } from "lucide-react"
import { AddPublisherForm } from "@/components/AddPublisherForm"
import { PublisherMark } from "@/components/brand/EntityMark"
import { MediaChannelTag, mediaChannelTagRowClassName } from "@/components/dashboard/MediaChannelTag"
import { CounterTile } from "@/components/layout/CounterTile"
import { PageHeader } from "@/components/layout/PageHeader"
import { PublisherDuplicatesBanner } from "@/components/publishers/PublisherDuplicatesBanner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { CSVExportButton } from "@/components/ui/csv-export-button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { SortableTableHeader, type SortDirection } from "@/components/ui/sortable-table-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { PublisherListTotals } from "@/lib/api/dashboard/publisherTotals"
import { formatDateShort } from "@/lib/format/date"
import { formatMoney, formatMoneyCompact } from "@/lib/format/money"
import { billedByLabel, isBilledByAa, publisherMediaTypeLabels, publisherTypeLabel } from "@/lib/publisher/labels"
import { publisherHubPath } from "@/lib/publisher/publisherHubPath"
import { matchTextAny, normalizeSearchText } from "@/lib/search/matchText"
import type { Publisher } from "@/lib/types/publisher"
import { cn } from "@/lib/utils"

type SortKey = "name" | "booked" | "clients" | "live" | "latest"
type CounterId = "all" | "used" | "live" | "aa"
const ANY = "__any"

/** Publishers list (Q635-637, Q644): counters that filter, filters, money columns, one table. */
export function PublishersPageClient({ totals }: { totals: Record<number, PublisherListTotals> | null }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const publisherFilter = searchParams?.get("publisher")?.trim() || ""

  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [publishers, setPublishers] = useState<Publisher[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [counter, setCounter] = useState<CounterId>(totals && !publisherFilter ? "used" : "all")
  const [mediaType, setMediaType] = useState(ANY)
  const [type, setType] = useState(ANY)
  const [billedBy, setBilledBy] = useState(ANY)
  const [sortKey, setSortKey] = useState<SortKey>(totals ? "booked" : "name")
  const [sortDir, setSortDir] = useState<Exclude<SortDirection, null>>(totals ? "desc" : "asc")

  useEffect(() => {
    void fetchPublishers()
  }, [])

  async function fetchPublishers() {
    setIsLoading(true)
    setLoadError(null)
    try {
      const response = await fetch("/api/publishers")
      if (!response.ok) throw new Error("Failed to fetch publishers")
      setPublishers(await response.json())
    } catch (error) {
      console.error("Error fetching publishers:", error)
      const isNetwork = error instanceof TypeError || (error instanceof Error && error.message === "Failed to fetch")
      setLoadError(
        isNetwork
          ? "We couldn't reach the server. Check your connection and try again."
          : "Something went wrong while loading publishers.",
      )
    } finally {
      setIsLoading(false)
    }
  }

  const totalFor = (p: Publisher): PublisherListTotals | undefined => totals?.[p.id]

  const counts = useMemo(() => {
    let used = 0
    let booked = 0
    let live = 0
    let liveCampaigns = 0
    let aa = 0
    for (const p of publishers) {
      const t = totals?.[p.id]
      if (t && t.bookedFy > 0) {
        used += 1
        booked += t.bookedFy
      }
      if (t && t.live > 0) {
        live += 1
        liveCampaigns += t.live
      }
      if (isBilledByAa(p)) aa += 1
    }
    return { used, booked, live, liveCampaigns, aa }
  }, [publishers, totals])

  const mediaTypeOptions = useMemo(() => {
    const labels = new Set<string>()
    for (const p of publishers) for (const label of publisherMediaTypeLabels(p)) labels.add(label)
    return [{ value: ANY, label: "Any media type" }, ...[...labels].sort().map((l) => ({ value: l, label: l }))]
  }, [publishers])

  const rows = useMemo(() => {
    const exact = publisherFilter ? normalizeSearchText(publisherFilter) : ""
    const q = search.trim()
    const out = publishers.filter((p) => {
      if (exact && normalizeSearchText(p.publisher_name || "") !== exact) return false
      if (q && !matchTextAny([p.publisher_name, p.publisherid], q)) return false
      const t = totals?.[p.id]
      if (counter === "used" && !(t && t.bookedFy > 0)) return false
      if (counter === "live" && !(t && t.live > 0)) return false
      if (counter === "aa" && !isBilledByAa(p)) return false
      if (mediaType !== ANY && !publisherMediaTypeLabels(p).includes(mediaType)) return false
      if (type !== ANY && p.publishertype !== type) return false
      if (billedBy !== ANY && (billedBy === "aa") !== isBilledByAa(p)) return false
      return true
    })
    const mult = sortDir === "asc" ? 1 : -1
    const byName = (a: Publisher, b: Publisher) =>
      (a.publisher_name || "").localeCompare(b.publisher_name || "", undefined, { sensitivity: "base" })
    out.sort((a, b) => {
      const ta = totals?.[a.id]
      const tb = totals?.[b.id]
      let cmp = 0
      if (sortKey === "name") cmp = byName(a, b)
      else if (sortKey === "booked") cmp = (ta?.bookedFy ?? 0) - (tb?.bookedFy ?? 0)
      else if (sortKey === "clients") cmp = (ta?.clients ?? 0) - (tb?.clients ?? 0)
      else if (sortKey === "live") cmp = (ta?.live ?? 0) - (tb?.live ?? 0)
      else cmp = (ta?.latestStart ?? "").localeCompare(tb?.latestStart ?? "")
      return cmp !== 0 ? mult * cmp : byName(a, b)
    })
    return out
  }, [publishers, totals, publisherFilter, search, counter, mediaType, type, billedBy, sortKey, sortDir])

  const toggleSort = (key: SortKey) => {
    if (sortKey !== key) {
      setSortKey(key)
      setSortDir(key === "name" ? "asc" : "desc")
    } else {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"))
    }
  }

  const pickCounter = (id: CounterId) => setCounter((current) => (current === id ? "all" : id))

  const csvData = rows.map((p) => {
    const t = totalFor(p)
    return {
      publisher_name: p.publisher_name,
      publisherid: p.publisherid,
      type: publisherTypeLabel(p.publishertype),
      billed_by: billedByLabel(p.billingagency).replace(/^Billed by /, ""),
      media_types: publisherMediaTypeLabels(p).join("; "),
      media_this_fy: totals ? Math.round(t?.bookedFy ?? 0) : "",
      clients: totals ? (t?.clients ?? 0) : "",
      live_campaigns: totals ? (t?.live ?? 0) : "",
      latest_start: t?.latestStart ?? "",
    }
  })
  const csvHeaders = {
    publisher_name: "Publisher",
    publisherid: "Publisher ID",
    type: "Type",
    billed_by: "Billed by",
    media_types: "Media types",
    media_this_fy: "Media this FY (ex GST)",
    clients: "Clients",
    live_campaigns: "Live campaigns",
    latest_start: "Latest start",
  }

  const money = (p: Publisher) => {
    if (!totals) return "—"
    const t = totalFor(p)
    return t ? formatMoney(t.bookedFy, { decimals: 0 }) : <span className="text-muted-foreground">$0</span>
  }

  return (
    <div className="w-full max-w-none space-y-6 px-4 pb-12 pt-6 md:px-6 md:pt-8">
      <PageHeader
        title="Publishers"
        lede="Who we book, how much, and for whom. Media this financial year comes from published plans, ex GST."
        actions={
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button>Add publisher</Button>
            </DialogTrigger>
            <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
              <div className="min-h-0 flex-1 overflow-y-auto p-6">
                <DialogHeader>
                  <DialogTitle>Add a publisher</DialogTitle>
                  <DialogDescription className="sr-only">Add a new publisher to the directory.</DialogDescription>
                </DialogHeader>
                <AddPublisherForm
                  onSuccess={() => {
                    setIsAddDialogOpen(false)
                    void fetchPublishers()
                  }}
                />
              </div>
            </DialogContent>
          </Dialog>
        }
      />

      {!isLoading && !loadError ? <PublisherDuplicatesBanner publishers={publishers} /> : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <CounterTile label="All publishers" count={isLoading ? null : publishers.length} detail="in the directory" pressed={counter === "all"} onClick={() => setCounter("all")} />
        <CounterTile
          label="Used this FY"
          count={isLoading || !totals ? null : counts.used}
          detail={totals ? `${formatMoneyCompact(counts.booked)} booked` : "not available"}
          pressed={counter === "used"}
          onClick={() => pickCounter("used")}
        />
        <CounterTile
          label="Live now"
          count={isLoading || !totals ? null : counts.live}
          detail={totals ? `on ${counts.liveCampaigns} live ${counts.liveCampaigns === 1 ? "campaign" : "campaigns"}` : "not available"}
          pressed={counter === "live"}
          onClick={() => pickCounter("live")}
        />
        <CounterTile label="Billed by AA" count={isLoading ? null : counts.aa} detail="Advertising Associates" pressed={counter === "aa"} onClick={() => pickCounter("aa")} />
      </div>

      <section className="space-y-3 rounded-card border border-border bg-card p-4" aria-label="Publishers" aria-busy={isLoading}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input className="h-9 pl-8" placeholder="Search publishers" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search publishers by name or ID" />
          </div>
          <Combobox options={mediaTypeOptions} value={mediaType} onValueChange={(v) => setMediaType(v || ANY)} placeholder="Media type" preserveOrder buttonClassName="h-9 w-full sm:w-48" />
          <Combobox
            options={[
              { value: ANY, label: "Any type" },
              { value: "direct", label: "Direct" },
              { value: "internal_biddable", label: "Internal biddable" },
            ]}
            value={type}
            onValueChange={(v) => setType(v || ANY)}
            placeholder="Type"
            preserveOrder
            buttonClassName="h-9 w-full sm:w-44"
          />
          <Combobox
            options={[
              { value: ANY, label: "Anyone bills" },
              { value: "am", label: "Billed by Assembled Media" },
              { value: "aa", label: "Billed by AA" },
            ]}
            value={billedBy}
            onValueChange={(v) => setBilledBy(v || ANY)}
            placeholder="Billed by"
            preserveOrder
            buttonClassName="h-9 w-full sm:w-56"
          />
          {publisherFilter ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 py-1 pl-3 pr-1 text-sm" role="status">
              <span className="max-w-[20rem] truncate">
                <span className="text-muted-foreground">Publisher: </span>
                {publisherFilter}
              </span>
              <Button variant="ghost" size="icon" className="h-7 w-7 rounded-full" asChild>
                <Link href="/publishers" aria-label="Clear publisher filter and show all publishers">
                  <X className="h-4 w-4" />
                </Link>
              </Button>
            </span>
          ) : null}
          <span className="ml-auto text-sm text-muted-foreground">
            {rows.length.toLocaleString("en-AU")} of {publishers.length.toLocaleString("en-AU")}
          </span>
          <CSVExportButton data={csvData} filename="publishers.csv" headers={csvHeaders} buttonText="Download CSV" />
        </div>

        {loadError ? (
          <div role="alert" className="flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
            <p className="min-w-0 flex-1">{loadError}</p>
            <Button type="button" variant="outline" className="h-8 shrink-0" onClick={() => void fetchPublishers()}>
              Retry
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableTableHeader label="Publisher" direction={sortKey === "name" ? sortDir : null} onToggle={() => toggleSort("name")} />
                  <TableHead>Media types</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Billed by</TableHead>
                  <SortableTableHeader label="Media this FY" align="right" direction={sortKey === "booked" ? sortDir : null} onToggle={() => toggleSort("booked")} />
                  <SortableTableHeader label="Clients" align="right" direction={sortKey === "clients" ? sortDir : null} onToggle={() => toggleSort("clients")} />
                  <SortableTableHeader label="Live campaigns" align="right" direction={sortKey === "live" ? sortDir : null} onToggle={() => toggleSort("live")} />
                  <SortableTableHeader label="Latest start" align="right" direction={sortKey === "latest" ? sortDir : null} onToggle={() => toggleSort("latest")} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={8}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                      {publishers.length === 0 ? "No publishers loaded." : "No publishers match these filters."}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((p) => {
                    const href = publisherHubPath(p)
                    const t = totalFor(p)
                    return (
                      <TableRow
                        key={p.id}
                        className="cursor-pointer"
                        onClick={(event) => {
                          // The name is a real link (new tab, keyboard); a click on it is its own.
                          if ((event.target as HTMLElement).closest("a")) return
                          router.push(href)
                        }}
                      >
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <PublisherMark name={p.publisher_name || "Publisher"} colour={p.publisher_colour} size="sm" />
                            <div className="min-w-0">
                              <Link href={href} className="block truncate font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                {p.publisher_name}
                              </Link>
                              <span className="block truncate text-xs text-muted-foreground">{p.publisherid}</span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className={mediaChannelTagRowClassName}>
                            {publisherMediaTypeLabels(p).map((label) => (
                              <MediaChannelTag key={label} label={label} />
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{publisherTypeLabel(p.publishertype)}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={cn("whitespace-nowrap normal-case", isBilledByAa(p) && "border-primary/40")}>
                            {isBilledByAa(p) ? "AA" : "Assembled Media"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(p)}</TableCell>
                        <TableCell className="text-right tabular-nums">{totals ? (t?.clients ?? 0) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{totals ? (t?.live ?? 0) : "—"}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {!totals ? "—" : t?.latestStart ? formatDateShort(t.latestStart) : <span className="text-muted-foreground">None</span>}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  )
}
