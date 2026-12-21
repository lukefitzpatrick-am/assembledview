"use client"

/**
 * Admin > M365 reconciliation: zz Previous Campaigns (switch
 * m365_previous_campaigns, SQL 0167; Luke, Q490 to Q499). Which clients the
 * daily rule acts on (turn on or off), what it moves next, a Run now button,
 * and every move with Move back.
 */
import { useCallback, useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { clientFeatureOn } from "@/lib/features/client"
import { formatDateShort } from "@/lib/format/date"
import { REASON_TEXT, type MoveReason } from "@/lib/m365/links/previousCampaigns"

type Due = { mba: string; campaignName: string; clientCode: string; reason: MoveReason; fy: string | null }
type Skip = { mba: string; clientCode: string; why: string }
type Move = {
  id: number
  mbaNumber: string
  clientCode: string
  reason: string
  fy: string
  folderName: string
  toWebUrl: string
  channelArchived: boolean
  lastError: string | null
  movedBy: string
  movedAt: string
  undoneAt: string | null
  undoneByEmail: string | null
}
type State = {
  clients: { code: string; by: string; at: string }[]
  linkedClients: { code: string; name: string }[]
  due: Due[]
  held: Skip[]
  renames: Rename[]
  moves: Move[]
}
type Rename = { mba: string; clientCode: string; campaignName: string; linkName: string; zzName: string }
type RunResult = { renamed: { mba: string }[]; moved: { mba: string; to: string; archived: boolean; error?: string }[]; skipped: Skip[]; left: number }

const reasonText = (r: string) => (r in REASON_TEXT ? REASON_TEXT[r as MoveReason] : "Moved by a person")

export function PreviousCampaignsSection() {
  if (!clientFeatureOn("m365_previous_campaigns")) return null
  return <Section />
}

function Section() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [run, setRun] = useState<RunResult | null>(null)
  const [pick, setPick] = useState("")
  const [confirmBack, setConfirmBack] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/m365-links/previous-campaigns").catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as Partial<State> & { error?: string }
    if (!res?.ok) return setError(b.error ?? "Could not read the moves.")
    setError(null)
    setState({ clients: b.clients ?? [], linkedClients: b.linkedClients ?? [], due: b.due ?? [], held: b.held ?? [], renames: b.renames ?? [], moves: b.moves ?? [] })
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function post(key: string, body: Record<string, unknown>, done: (b: Record<string, unknown>) => string | null) {
    setBusy(key)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/previous-campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as Record<string, unknown>
    setBusy(null)
    setMessage(res?.ok ? done(b) : (typeof b.error === "string" ? b.error : "That didn't work."))
    void load()
  }

  if (error) {
    return (
      <section className="space-y-2">
        <h2 className="text-lg font-medium text-foreground">zz Previous Campaigns</h2>
        <p className="text-sm text-muted-foreground">{error}</p>
      </section>
    )
  }
  if (!state) return null
  const on = new Set(state.clients.map((c) => c.code))
  const canTurnOn = state.linkedClients.filter((c) => !on.has(c.code))
  const active = state.moves.filter((m) => !m.undoneAt)

  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-medium text-foreground">zz Previous Campaigns</h2>
        <p className="text-sm text-muted-foreground">
          Every morning AV moves the folder of a cancelled campaign, or one whose published end date is more than 6 months ago, into zz
          Previous Campaigns / the financial year it started, and archives its channel (read only, posts kept). Only for the clients
          turned on below. Nothing is deleted; Move back undoes a move.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Turned on for:</span>
        {state.clients.length === 0 ? <span className="text-muted-foreground">no clients yet</span> : null}
        {state.clients.map((c) => (
          <Badge key={c.code} variant="outline" className="gap-1">
            {c.code}
            <button
              type="button"
              className="ml-1 underline underline-offset-2"
              aria-label={`Turn off for ${c.code}`}
              disabled={busy !== null}
              onClick={() => void post(`off-${c.code}`, { action: "client_off", code: c.code }, () => `Turned off for ${c.code}. Nothing already moved changes.`)}
            >
              turn off
            </button>
          </Badge>
        ))}
        {canTurnOn.length ? (
          <span className="flex items-center gap-2">
            <Select value={pick} onValueChange={setPick}>
              <SelectTrigger className="h-8 w-56" aria-label="Client to turn on">
                <SelectValue placeholder="Add a client" />
              </SelectTrigger>
              <SelectContent>
                {canTurnOn.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="outline"
              disabled={!pick || busy !== null}
              onClick={() => void post("on", { action: "client_on", code: pick }, () => `Turned on for ${pick}. Its campaigns move at the next run.`)}
            >
              Turn on
            </Button>
          </span>
        ) : null}
        <Button
          size="sm"
          variant="action"
          className="ml-auto"
          disabled={busy !== null || state.clients.length === 0}
          onClick={() =>
            void post("run", { action: "run" }, (b) => {
              const r = b as unknown as RunResult
              setRun(r)
              return `Renamed ${r.renamed?.length ?? 0}, moved ${r.moved?.length ?? 0}, skipped ${r.skipped?.length ?? 0}${r.left ? `, ${r.left} left for the next run` : ""}.`
            })
          }
        >
          {busy === "run" ? "Running…" : "Run now"}
        </Button>
      </div>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      {run && (run.skipped.length || run.moved.some((m) => m.error)) ? (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {run.moved
            .filter((m) => m.error)
            .map((m) => (
              <li key={`m-${m.mba}`} className="text-tone-attention-fg">
                {m.mba}: {m.error}
              </li>
            ))}
          {run.skipped.map((s, i) => (
            <li key={`s-${i}-${s.mba}`}>
              Skipped {s.mba}: {s.why}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Next to rename &quot;zz - &quot; ({state.renames.length})</h3>
        <p className="text-sm text-muted-foreground">
          Channels of campaigns that ended more than 3 months ago get &quot;zz - &quot; in front, so they sit at the bottom of the Team. Teams renames each folder about a minute
          later. Run now renames up to 20 at a time; press it again for the rest.
        </p>
        {state.renames.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is due for the clients turned on.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Now</TableHead>
                <TableHead>Becomes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.renames.map((r) => (
                <TableRow key={`r-${r.mba}`}>
                  <TableCell>{r.clientCode}</TableCell>
                  <TableCell>{r.linkName}</TableCell>
                  <TableCell>{r.zzName}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Next to move ({state.due.length})</h3>
        {state.due.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is due for the clients turned on.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead>Why</TableHead>
                <TableHead>Goes to</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.due.map((d) => (
                <TableRow key={d.mba}>
                  <TableCell>{d.clientCode}</TableCell>
                  <TableCell>
                    {d.campaignName} <span className="text-muted-foreground">{d.mba}</span>
                  </TableCell>
                  <TableCell>{REASON_TEXT[d.reason]}</TableCell>
                  <TableCell>{d.fy ? `zz Previous Campaigns / ${d.fy}` : "No start date (will be skipped)"}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void post(`move-${d.mba}`, { action: "move", mba: d.mba }, () => `Moved ${d.mba}.`)}>
                      {busy === `move-${d.mba}` ? "Moving…" : "Move now"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {state.held.length ? (
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {state.held.map((h) => (
              <li key={h.mba}>
                {h.mba}: {h.why}{" "}
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void post(`move-${h.mba}`, { action: "move", mba: h.mba }, () => `Moved ${h.mba}.`)}>
                  Move
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Moved ({active.length} in zz Previous Campaigns)</h3>
        {state.moves.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing moved yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Campaign</TableHead>
                <TableHead>Why</TableHead>
                <TableHead>Now in</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.moves.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    {formatDateShort(m.movedAt)}
                    <span className="block text-xs text-muted-foreground">{m.movedBy}</span>
                  </TableCell>
                  <TableCell>
                    {m.mbaNumber} <span className="text-muted-foreground">{m.clientCode}</span>
                  </TableCell>
                  <TableCell>{reasonText(m.reason)}</TableCell>
                  <TableCell>
                    {m.undoneAt ? (
                      <span className="text-muted-foreground">
                        Moved back {formatDateShort(m.undoneAt)} by {m.undoneByEmail}
                      </span>
                    ) : (
                      <a className="underline underline-offset-2" href={m.toWebUrl} target="_blank" rel="noreferrer">
                        {m.fy} / {m.folderName}
                      </a>
                    )}
                  </TableCell>
                  <TableCell>
                    {m.undoneAt ? null : m.channelArchived ? "Archived" : <span className="text-tone-attention-fg">{m.lastError ?? "Not archived yet"}</span>}
                  </TableCell>
                  <TableCell className="text-right">
                    {m.undoneAt ? null : confirmBack === m.mbaNumber ? (
                      <span className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="action"
                          disabled={busy !== null}
                          onClick={() => {
                            setConfirmBack(null)
                            void post(`back-${m.mbaNumber}`, { action: "back", mba: m.mbaNumber }, (b) =>
                              typeof b.error === "string" ? b.error : `Moved ${m.mbaNumber} back and unarchived its channel.`,
                            )
                          }}
                        >
                          Folder back to the top, unarchive
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmBack(null)}>
                          Cancel
                        </Button>
                      </span>
                    ) : (
                      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirmBack(m.mbaNumber)}>
                        {busy === `back-${m.mbaNumber}` ? "Moving back…" : "Move back"}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </section>
  )
}
