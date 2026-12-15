"use client"

/**
 * Admin > Microsoft 365, Clients tab (Luke Q590-Q594, option 2): a client
 * list on the left; on the right everything for the picked client (its Team,
 * General folders, the zz Previous Campaigns rule and every AV campaign with
 * its link and what the rule does), or the cross-client lists (To link, To
 * move). Clicking a campaign opens what Microsoft says now (Q593).
 */
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Fragment, useCallback, useEffect, useMemo, useState } from "react"
import { ClientGeneralCheck } from "@/components/m365/ClientGeneralCheck"
import { CampaignTeamsAudit } from "@/components/m365/CampaignTeamsAudit"
import { M365LinksAdminSection } from "@/components/m365/M365LinksAdminSection"
import { PreviousCampaignsSection } from "@/components/m365/PreviousCampaignsSection"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { clientFeatureOn } from "@/lib/features/client"
import { formatDateShort } from "@/lib/format/date"
import type { ClientCampaign, ClientView, LiveState } from "@/lib/m365/links/clientView"
import { cn } from "@/lib/utils"

type LinkRow = { recordType: string; clientCode: string | null; name: string }
type ClientItem = {
  code: string
  name: string
  campaigns: number
  toMove: number
}

/** A read never sits on "Reading…": after 25 seconds it stops and says so (Luke, 15 Dec: the page looked stuck). */
const READ_LIMIT_MS = 25_000

async function getJson<T>(url: string): Promise<{ ok: boolean; data: T & { error?: string } }> {
  let timedOut = false
  const res = await fetch(url, { signal: AbortSignal.timeout(READ_LIMIT_MS) }).catch((err: unknown) => {
    timedOut = err instanceof DOMException && err.name === "TimeoutError"
    return null
  })
  const data = ((await res?.json().catch(() => null)) ?? {}) as T & { error?: string }
  if (!res) data.error = timedOut ? "This took more than 25 seconds, so AV stopped waiting. Press Refresh or press Try again." : "Could not reach AV."
  return { ok: Boolean(res?.ok), data }
}

async function postMove(body: Record<string, unknown>): Promise<string> {
  const res = await fetch("/api/admin/m365-links/previous-campaigns", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null)
  const b = ((await res?.json().catch(() => null)) ?? {}) as Record<string, unknown>
  if (!res?.ok) return typeof b.error === "string" ? b.error : "That didn't work."
  if (typeof b.error === "string") return b.error
  if (Array.isArray(b.moved) && Array.isArray(b.skipped)) {
    const skipped = b.skipped as { mba: string; why: string }[]
    const left = typeof b.left === "number" && b.left ? ` ${b.left} left for the next run.` : ""
    return `Moved ${b.moved.length}, skipped ${skipped.length}.${left}${skipped.map((x) => ` ${x.mba}: ${x.why}`).join("")}`
  }
  return "Done."
}

export function M365AdminClients() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const view = params.get("client") ?? "to_link"
  const [clients, setClients] = useState<ClientItem[] | null>(null)
  const [due, setDue] = useState(0)
  const [find, setFind] = useState("")
  const [error, setError] = useState<string | null>(null)
  const prevOn = clientFeatureOn("m365_previous_campaigns")

  const loadList = useCallback(async () => {
    const [links, prev] = await Promise.all([
      getJson<{ links?: LinkRow[] }>("/api/admin/m365-links"),
      prevOn ? getJson<{ due?: { clientCode: string }[] }>("/api/admin/m365-links/previous-campaigns") : null,
    ])
    if (!links.ok) return setError(links.data.error ?? "Could not read the links.")
    const rows = links.data.links ?? []
    const dueRows = prev?.ok ? (prev.data.due ?? []) : []
    setDue(dueRows.length)
    setClients(
      rows
        .filter((l) => l.recordType === "client" && l.clientCode)
        .map((l) => ({
          code: l.clientCode!,
          name: l.name,
          campaigns: rows.filter((r) => r.recordType === "campaign" && r.clientCode === l.clientCode).length,
          toMove: dueRows.filter((d) => d.clientCode === l.clientCode).length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    )
  }, [prevOn])

  useEffect(() => {
    void loadList()
  }, [loadList])

  const pick = (v: string) =>
    router.replace(`${pathname}?client=${encodeURIComponent(v)}`, {
      scroll: false,
    })
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase()
    return (clients ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || c.code.includes(q))
  }, [clients, find])

  const item = (key: string, label: string, badge: React.ReactNode) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => pick(key)}
        aria-current={view === key ? "page" : undefined}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted",
          view === key && "bg-muted font-medium",
        )}
      >
        <span className="truncate">{label}</span>
        {badge}
      </button>
    </li>
  )

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <nav aria-label="Clients" className="space-y-3 rounded-card border border-border bg-card p-3 shadow-e1 lg:sticky lg:top-4 lg:self-start">
        <ul className="space-y-0.5">
          <li className="px-2.5 pb-1 text-xs uppercase tracking-wide text-muted-foreground">All clients</li>
          {item("to_link", "To link and linked", null)}
          {prevOn
            ? item(
                "to_move",
                "zz Previous Campaigns",
                due ? (
                  <Badge size="sm" variant="action">
                    {due} to move
                  </Badge>
                ) : null,
              )
            : null}
        </ul>
        <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a client" aria-label="Find a client" />
        {error ? <p className="text-sm text-muted-foreground">{error}</p> : null}
        {!clients && !error ? <p className="px-2.5 text-sm text-muted-foreground">Reading clients…</p> : null}
        <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto">
          {shown.map((c) =>
            item(
              c.code,
              c.name,
              c.toMove ? (
                <Badge size="sm" variant="action">
                  {c.toMove} to move
                </Badge>
              ) : (
                <span className="text-xs text-muted-foreground num">{c.campaigns}</span>
              ),
            ),
          )}
          {clients && shown.length === 0 ? <li className="px-2.5 text-sm text-muted-foreground">No linked client matches.</li> : null}
        </ul>
      </nav>
      <div className="min-w-0">
        {view === "to_link" ? (
          <M365LinksAdminSection />
        ) : view === "to_move" ? (
          <PreviousCampaignsSection />
        ) : (
          <ClientDetail key={view} code={view} onChange={loadList} />
        )}
      </div>
    </div>
  )
}

type Filter = "all" | "moves" | "moved" | "not_linked"

function ruleBadge(c: ClientCampaign) {
  if (c.rule === "moves")
    return (
      <Badge size="sm" variant="action">
        {c.ruleText}
      </Badge>
    )
  if (c.rule === "moved")
    return (
      <Badge size="sm" variant="info">
        {c.ruleText}
      </Badge>
    )
  if (c.rule === "held")
    return (
      <Badge size="sm" variant="warning" title={c.ruleText}>
        Moved back: left alone
      </Badge>
    )
  if (c.rule === "not_linked") return <span className="text-muted-foreground">{c.ruleText}</span>
  return <span className="text-muted-foreground">Stays</span>
}

function ClientDetail({ code, onChange }: { code: string; onChange: () => void }) {
  const [data, setData] = useState<ClientView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>("all")
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [stamp, setStamp] = useState(0)
  const prevOn = clientFeatureOn("m365_previous_campaigns")

  const load = useCallback(async () => {
    const { ok, data: d } = await getJson<ClientView>(`/api/admin/m365-links/client-view?code=${encodeURIComponent(code)}`)
    if (!ok) return setError(d.error ?? "Could not read this client.")
    setError(null)
    setData(d)
    setStamp((n) => n + 1)
  }, [code])

  useEffect(() => {
    void load()
  }, [load])

  async function act(key: string, body: Record<string, unknown>) {
    setBusy(key)
    setMessage(null)
    setConfirm(null)
    setMessage(await postMove(body))
    setBusy(null)
    await load()
    onChange()
  }

  if (error)
    return (
      <div className="space-y-2 text-sm text-muted-foreground">
        <p>{error}</p>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    )
  if (!data) return <p className="text-sm text-muted-foreground">Reading {code}…</p>
  const count = (r: Filter) => data.campaigns.filter((c) => c.rule === r).length
  const rows = filter === "all" ? data.campaigns : data.campaigns.filter((c) => c.rule === filter)
  const linked = data.campaigns.filter((c) => c.linked).length

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-card border border-border bg-card p-4 shadow-e1">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-medium text-foreground">{data.link?.name ?? code}</h2>
            <p className="text-sm text-muted-foreground">Client code {code}</p>
          </div>
          {data.link ? (
            <>
              <Badge variant="success">Linked to its Team</Badge>
              <Button asChild size="sm" variant="outline">
                <a href={data.link.webUrl} target="_blank" rel="noreferrer">
                  Open site
                </a>
              </Button>
            </>
          ) : (
            <Badge variant="warning">Not linked to a Team</Badge>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Campaigns in AV</dt>
            <dd className="text-xl font-medium num">{data.campaigns.length}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Linked to Teams</dt>
            <dd className="text-xl font-medium num">{linked}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{data.ruleOn ? "Will move" : "Due (rule off)"}</dt>
            <dd className="text-xl font-medium num">{count("moves")}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Moved</dt>
            <dd className="text-xl font-medium num">{count("moved")}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {prevOn && data.ruleOn !== null ? (
            <>
              <span>
                Daily zz Previous Campaigns rule:{" "}
                <Badge size="sm" variant={data.ruleOn ? "success" : "secondary"}>
                  {data.ruleOn ? "On for this client" : "Off for this client"}
                </Badge>
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null || !data.link}
                onClick={() =>
                  act("rule", {
                    action: data.ruleOn ? "client_off" : "client_on",
                    code,
                  })
                }
              >
                {data.ruleOn ? "Turn off" : "Turn on"}
              </Button>
              <Button
                size="sm"
                variant="action"
                disabled={busy !== null}
                onClick={() => act("run", { action: "run" })}
                title="Runs the rule now for every client it is on for, the same as the 6:30am run"
              >
                {busy === "run" ? "Running…" : "Run the rule now"}
              </Button>
            </>
          ) : null}
          <ClientGeneralCheck key={stamp} code={code} />
        </div>
        {message ? (
          <p role="status" className="text-sm text-muted-foreground">
            {message}
          </p>
        ) : null}
      </section>

      <section className="space-y-3 rounded-card border border-border bg-card p-4 shadow-e1">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="flex-1 text-base font-medium text-foreground">Campaigns</h3>
          <Segmented value={filter} onValueChange={(v) => v && setFilter(v as Filter)} aria-label="Show">
            <SegmentedItem value="all">All {data.campaigns.length}</SegmentedItem>
            <SegmentedItem value="moves">{data.ruleOn ? "Will move" : "Due"} {count("moves")}</SegmentedItem>
            <SegmentedItem value="moved">Moved {count("moved")}</SegmentedItem>
            <SegmentedItem value="not_linked">Not linked {count("not_linked")}</SegmentedItem>
          </Segmented>
        </div>
        <p className="text-xs text-muted-foreground">Click a campaign to see what Microsoft says now.</p>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campaign</TableHead>
                <TableHead>AV status</TableHead>
                <TableHead>Published end</TableHead>
                <TableHead>Teams link</TableHead>
                <TableHead>zz Previous Campaigns rule</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    Nothing here.
                  </TableCell>
                </TableRow>
              ) : null}
              {rows.map((c) => (
                <Fragment key={c.mba}>
                  <TableRow
                    className="interactive-row cursor-pointer"
                    onClick={() => setOpen(open === c.mba ? null : c.mba)}
                  >
                    <TableCell>
                      <button type="button" className="text-left" aria-expanded={open === c.mba} onClick={(e) => (e.stopPropagation(), setOpen(open === c.mba ? null : c.mba))}>
                        <span className="font-mono text-sm">{c.mba}</span> <span className="text-foreground">{c.name}</span>
                      </button>
                    </TableCell>
                    <TableCell className="capitalize">{c.status ?? "—"}</TableCell>
                    <TableCell className="num">{c.publishedEnd ? formatDateShort(c.publishedEnd) : "—"}</TableCell>
                    <TableCell>
                      {!c.linked ? (
                        <Badge size="sm" variant="warning">
                          Not linked
                        </Badge>
                      ) : c.linkStatus && c.linkStatus !== "ready" ? (
                        <Badge size="sm" variant="attention" title={c.lastError ?? undefined}>
                          {c.linkStatus}
                        </Badge>
                      ) : (
                        <Badge size="sm" variant="success">
                          {c.channelWebUrl ? "Channel and folder" : "Folder only"}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{ruleBadge(c)}</TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      {prevOn && (c.rule === "moves" || (c.rule === "held" && c.linked)) ? (
                        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => act(c.mba, { action: "move", mba: c.mba })}>
                          {busy === c.mba ? "Moving…" : "Move now"}
                        </Button>
                      ) : prevOn && c.rule === "moved" ? (
                        confirm === c.mba ? (
                          <span className="inline-flex gap-1">
                            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => act(c.mba, { action: "back", mba: c.mba })}>
                              {busy === c.mba ? "Moving back…" : "Yes, move back"}
                            </Button>
                            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirm(null)}>
                              Cancel
                            </Button>
                          </span>
                        ) : (
                          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setConfirm(c.mba)}>
                            Move back
                          </Button>
                        )
                      ) : (
                        <Button asChild size="sm" variant="ghost">
                          <Link href={`/mediaplans/mba/${encodeURIComponent(c.mba)}`}>{c.linked ? "Open campaign" : "Link on campaign"}</Link>
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                  {open === c.mba ? (
                    <TableRow>
                      <TableCell colSpan={6} className="bg-muted/40">
                        <LivePanel key={`${c.mba}:${stamp}`} mba={c.mba} linked={c.linked} />
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}

/** What Microsoft says now about one campaign (Q593): folder place, channel archived or not, AV's moves and log. */
function LivePanel({ mba, linked }: { mba: string; linked: boolean }) {
  const [live, setLive] = useState<LiveState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    const { ok, data } = await getJson<LiveState>(`/api/admin/m365-links/client-view?mba=${encodeURIComponent(mba)}`)
    setBusy(false)
    if (!ok) return setError(data.error ?? "Could not read Microsoft 365.")
    setError(null)
    setLive(data)
  }, [mba])

  useEffect(() => {
    void load()
  }, [load])

  const fail = (v: object | null): v is { error: string } => Boolean(v && "error" in v)

  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">What Microsoft says now</span>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
          {busy ? "Reading…" : "Refresh"}
        </Button>
      </div>
      {error ? <p className="text-muted-foreground">{error}</p> : null}
      {!linked ? <p className="text-muted-foreground">Not linked to Teams. Link it on the campaign page.</p> : null}
      {live ? (
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[140px_1fr]">
          <dt className="text-muted-foreground">Folder</dt>
          <dd>
            {!live.folder ? (
              "—"
            ) : fail(live.folder) ? (
              live.folder.error
            ) : (
              <>
                {live.folder.name} <span className="text-muted-foreground">in {live.folder.where}</span>{" "}
                <a className="underline underline-offset-2" href={live.folder.webUrl} target="_blank" rel="noreferrer">
                  Open
                </a>
              </>
            )}
          </dd>
          <dt className="text-muted-foreground">Channel</dt>
          <dd>
            {!live.channel ? (
              "No channel linked"
            ) : fail(live.channel) ? (
              live.channel.error
            ) : (
              <>
                {live.channel.name}{" "}
                <Badge size="sm" variant={live.channel.archived ? "warning" : "success"}>
                  {live.channel.archived ? "Archived" : "Not archived"}
                </Badge>
                {live.channel.description ? <span className="block text-xs text-muted-foreground">{live.channel.description}</span> : null}
              </>
            )}
          </dd>
          <dt className="text-muted-foreground">Moves</dt>
          <dd>
            {live.moves.length === 0 ? (
              "None"
            ) : (
              <ul>
                {live.moves.map((m, i) => (
                  <li key={i}>
                    To {m.fy} on {formatDateShort(m.movedAt)} by {m.movedBy}
                    {m.undoneAt
                      ? `, moved back on ${formatDateShort(m.undoneAt)} by ${m.undoneBy ?? "a person"}`
                      : m.channelArchived
                        ? ", channel archived"
                        : `, channel not archived${m.lastError ? `: ${m.lastError}` : ""}`}
                  </li>
                ))}
              </ul>
            )}
          </dd>
          <dt className="text-muted-foreground">Last actions</dt>
          <dd>
            {live.log.length === 0 ? (
              "None"
            ) : (
              <ul>
                {live.log.map((l, i) => (
                  <li key={i} className={cn(l.outcome === "failure" && "text-destructive")}>
                    {new Date(l.at).toLocaleString("en-AU", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}{" "}
                    · {l.action.replaceAll("_", " ")} · {l.outcome}
                    {l.actor ? ` · ${l.actor}` : ""}
                    {l.error ? ` · ${l.error}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </dl>
      ) : null}
      {linked ? <CampaignTeamsAudit mba={mba} auto={false} /> : null}
    </div>
  )
}
