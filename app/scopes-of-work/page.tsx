"use client"

import { useState, useEffect, useMemo } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { filenameFromContentDisposition } from "@/lib/http/contentDisposition"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { ProgressBar } from "@/components/ui/ProgressBar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { FileText, MoreHorizontal, PlusCircle, Search } from "lucide-react"
import { MediaPlanEditorHero } from "@/components/mediaplans/MediaPlanEditorHero"
import { formatAUD } from "@/lib/format/money"
import { getMelbourneMonthISO } from "@/lib/dates/melbourne"
import { fetchClientsList } from "@/lib/clients/fetchClientsList"
import { formatScopeMonth, scopeMatchesVisibleSearch } from "@/lib/scopes/scopeListHelpers"
import { scopeHomeFacts, needsYou, type ScopeHomeFacts } from "@/lib/scopes/scopeHome"
import { resolveScopeStage, SCOPE_STAGES, type ScopeStage } from "@/lib/scopes/scopeStage"
import { SCOPE_TYPES, scopeTypeLabel } from "@/lib/scopes/scopeTemplates"
import { cn } from "@/lib/utils"
import { toast } from "@/components/ui/use-toast"

interface ScopeOfWork {
  id: number
  client_id?: number | null
  client_name: string
  scope_version: number
  scope_id?: string
  scope_date?: string
  project_name: string
  project_status: string
  scope_type?: string | null
  bill_shape?: string | null
  closed_on?: string | null
  signed_by_name?: string | null
  signed_on?: string | null
  cost: unknown
  billing_schedule?: unknown
  billingSchedule?: unknown
}

type ClientRow = { id: number; mp_client_name?: string; monthlyretainer?: number | string | null }

type Tile = "Draft" | "With client" | "Signed" | "Live" | "ending" | "closed" | "needs"

const STAGE_BADGE: Record<ScopeStage, "secondary" | "info" | "success" | "warning" | "danger"> = {
  Draft: "secondary",
  "With client": "info",
  Signed: "success",
  Live: "success",
  Completed: "secondary",
  Cancelled: "danger",
}

const TONE_TEXT = { danger: "text-status-critical-fg", warning: "text-status-behind-fg", neutral: "text-muted-foreground" }

const ALL = "__all__"

type Row = { scope: ScopeOfWork; facts: ScopeHomeFacts; typeLabel: string | null }

export default function ScopesOfWorkPage() {
  const router = useRouter()
  const [scopes, setScopes] = useState<ScopeOfWork[]>([])
  const [clients, setClients] = useState<ClientRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [client, setClient] = useState(ALL)
  const [type, setType] = useState(ALL)
  const [tile, setTile] = useState<Tile | null>(null)
  const [pdfLoadingId, setPdfLoadingId] = useState<number | null>(null)

  useEffect(() => {
    const load = async () => {
      try {
        const [response, clientList] = await Promise.all([fetch("/api/scopes-of-work"), fetchClientsList<ClientRow>()])
        if (!response.ok) throw new Error("Failed to fetch scopes of work")
        const data = await response.json()
        setScopes((Array.isArray(data) ? data : [data]) as ScopeOfWork[])
        // Clients only feed the media retainer check; the list still works without them.
        setClients(clientList.data)
      } catch (err) {
        console.error("Error fetching scopes of work:", err)
        setError(err instanceof Error ? err.message : "An unknown error occurred")
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [])

  const rows = useMemo<Row[]>(() => {
    const nowMonth = getMelbourneMonthISO()
    const retainerFor = (s: ScopeOfWork) => {
      const c =
        clients.find((c) => s.client_id != null && c.id === s.client_id) ??
        clients.find((c) => (c.mp_client_name ?? "").trim().toLowerCase() === (s.client_name ?? "").trim().toLowerCase())
      return Number(c?.monthlyretainer) || 0
    }
    return scopes.map((scope) => ({
      scope,
      facts: scopeHomeFacts(scope, nowMonth, retainerFor(scope)),
      typeLabel: scopeTypeLabel(scope.scope_type),
    }))
  }, [scopes, clients])

  const clientNames = useMemo(
    () => [...new Set(scopes.map((s) => s.client_name).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [scopes],
  )

  // Client, type and search narrow everything; the tiles count within that.
  const narrowed = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (client === ALL || r.scope.client_name === client) &&
        (type === ALL || r.scope.scope_type === type) &&
        (!q || scopeMatchesVisibleSearch(r.scope, q) || (r.typeLabel ?? "").toLowerCase().includes(q)),
    )
  }, [rows, client, type, searchTerm])

  const shown = useMemo(() => {
    // Closed scopes stay out of the default list (archive), unless picked or searched for.
    const list = narrowed.filter((r) => (tile ? tileMatch(tile, r) : !r.facts.closed || searchTerm.trim() !== ""))
    const stageOrder = (r: Row) => SCOPE_STAGES.indexOf(r.facts.stage)
    return list.sort(
      (a, b) =>
        Number(needsYou(b.facts)) - Number(needsYou(a.facts)) ||
        stageOrder(a) - stageOrder(b) ||
        (a.scope.project_name ?? "").localeCompare(b.scope.project_name ?? ""),
    )
  }, [narrowed, tile, searchTerm])

  const tiles: Array<{ key: Tile; label: string; sub: (rs: Row[]) => string }> = [
    { key: "Draft", label: "Draft", sub: (rs) => formatAUD(sumValue(rs)) },
    { key: "With client", label: "With client", sub: (rs) => formatAUD(sumValue(rs)) },
    { key: "Signed", label: "Signed", sub: (rs) => formatAUD(sumValue(rs)) },
    { key: "Live", label: "Live", sub: (rs) => `${formatAUD(sumValue(rs))} in total` },
    { key: "ending", label: "Ending in 2 months", sub: () => "renewal due" },
    { key: "closed", label: "Closed", sub: () => "completed or cancelled" },
  ]
  const needsCount = narrowed.filter((r) => needsYou(r.facts)).length

  async function downloadPdf(scope: ScopeOfWork) {
    setPdfLoadingId(scope.id)
    try {
      const response = await fetch("/api/scopes-of-work/generate-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: scope.id }),
      })
      if (!response.ok) throw new Error("Failed to generate PDF")
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = filenameFromContentDisposition(
        response.headers.get("Content-Disposition"),
        `Scope_${scope.client_name || "client"}_${scope.project_name || scope.id}.pdf`,
      )
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)
    } catch (e) {
      console.error(e)
      toast({
        title: "PDF failed",
        description: e instanceof Error ? e.message : "Could not generate PDF",
        variant: "destructive",
      })
    } finally {
      setPdfLoadingId(null)
    }
  }

  return (
    <div className="w-full min-h-screen">
      <div className="w-full space-y-4 px-4 py-6 md:px-6">
        <MediaPlanEditorHero
          className="mb-2"
          title="Scopes of work"
          Icon={FileText}
          detail={<p>Every scope, what it is worth, what has billed and what to do next.</p>}
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" onClick={() => router.push("/scopes-of-work/templates")}>
                Templates
              </Button>
              <Button onClick={() => router.push("/scopes-of-work/create")}>
                <PlusCircle className="mr-2 h-4 w-4" />
                New scope
              </Button>
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <Select value={client} onValueChange={setClient}>
            <SelectTrigger className="w-56" aria-label="Client">
              <SelectValue placeholder="All clients" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All clients</SelectItem>
              {clientNames.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="w-52" aria-label="Scope type">
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All types</SelectItem>
              {SCOPE_TYPES.map((t) => (
                <SelectItem key={t.key} value={t.key}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              placeholder="Search project, scope ID, type…"
              aria-label="Search scopes"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-72 pl-10"
            />
          </div>
        </div>

        {error ? <ErrorState title="Unable to load scopes" message={error} /> : null}

        {loading ? (
          <LoadingState rows={6} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" role="toolbar" aria-label="Filter scopes by stage">
              {tiles.map((t) => {
                const selected = tile === t.key
                const inTile = narrowed.filter((r) => tileMatch(t.key, r))
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setTile(selected ? null : t.key)}
                    className={cn(
                      "interactive rounded-card border p-3 text-left",
                      selected ? "border-am-ink bg-am-ink text-am-white" : "border-border bg-card",
                    )}
                  >
                    <span className={cn("text-xs", selected ? "text-am-white" : "text-muted-foreground")}>{t.label}</span>
                    <span className="num block text-2xl font-semibold">{inTile.length}</span>
                    <span className={cn("num block text-xs", selected ? "text-am-white" : "text-muted-foreground")}>
                      {t.sub(inTile)}
                    </span>
                  </button>
                )
              })}
            </div>

            {needsCount > 0 || tile === "needs" ? (
              <button
                type="button"
                aria-pressed={tile === "needs"}
                onClick={() => setTile(tile === "needs" ? null : "needs")}
                className={cn(
                  "interactive w-full rounded-card border p-3 text-left text-sm",
                  tile === "needs" ? "border-am-ink bg-am-ink text-am-white" : "border-border bg-surface-panel",
                )}
              >
                <span className="font-semibold">Needs you: {needsCount}</span>{" "}
                {tile === "needs" ? "Showing only these. Press again to show all." : "Show only the scopes with something to do."}
              </button>
            ) : null}

            {shown.length === 0 ? (
              <EmptyState
                title="No scopes here"
                message={tile || client !== ALL || type !== ALL || searchTerm ? "Nothing matches these filters." : "Create the first scope with New scope."}
              />
            ) : (
              <div className="overflow-x-auto rounded-card border border-border bg-card">
                <Table>
                  <TableHeader className="bg-surface-panel">
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Scope</TableHead>
                      <TableHead>Stage</TableHead>
                      <TableHead className="text-right">Value</TableHead>
                      <TableHead>Billed to date</TableHead>
                      <TableHead>Next bill</TableHead>
                      <TableHead>What to do</TableHead>
                      <TableHead className="text-right">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map(({ scope, facts, typeLabel }) => (
                      <TableRow key={scope.id} className="interactive-row">
                        <TableCell className="min-w-[16rem]">
                          <Link href={`/scopes-of-work/${scope.id}`} className="font-medium hover:underline">
                            {scope.project_name || "Untitled scope"}
                          </Link>
                          <div className="text-xs text-muted-foreground">
                            {[scope.client_name, typeLabel].filter(Boolean).join(" · ")}
                          </div>
                          <div className="num font-mono text-xs text-muted-foreground">
                            {scope.scope_id || "No ID"} · v{scope.scope_version ?? 1}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={STAGE_BADGE[facts.stage]} size="sm">
                            {resolveScopeStage(scope.project_status) ? facts.stage : scope.project_status}
                          </Badge>
                        </TableCell>
                        <TableCell className="num text-right">{facts.value > 0 ? formatAUD(facts.value) : "None"}</TableCell>
                        <TableCell className="min-w-[10rem]">
                          {facts.stage === "Draft" || facts.stage === "With client" ? (
                            <span className="text-xs text-muted-foreground">Not billed</span>
                          ) : (
                            <div className="max-w-[10rem] space-y-1">
                              <ProgressBar
                                value={facts.billedPct}
                                max={100}
                                size="sm"
                                animated={false}
                              />
                              <span className="num text-xs text-muted-foreground">
                                {formatAUD(facts.billedToDate)} of {formatAUD(facts.value)}
                              </span>
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="num whitespace-nowrap">{facts.nextBill ? formatScopeMonth(facts.nextBill) : "None"}</TableCell>
                        <TableCell className={cn("max-w-[22rem] text-sm", facts.action ? TONE_TEXT[facts.action.tone] : "")}>
                          {facts.action?.text ?? ""}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            <Button variant="outline" size="sm" onClick={() => router.push(`/scopes-of-work/${scope.id}`)}>
                              Open
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" aria-label={`More for ${scope.project_name || "scope"}`}>
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem disabled={pdfLoadingId === scope.id} onSelect={() => void downloadPdf(scope)}>
                                  Download PDF
                                </DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => router.push(`/scopes-of-work/${scope.id}/edit`)}>
                                  Edit
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

const tileMatch = (t: Tile, r: Row) =>
  t === "closed" ? r.facts.closed : t === "ending" ? r.facts.endingSoon : t === "needs" ? needsYou(r.facts) : r.facts.stage === t

const sumValue = (rs: Row[]) => rs.reduce((s, r) => s + r.facts.value, 0)
