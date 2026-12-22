"use client"

/**
 * Campaign path phase B, Admin > M365 reconciliation: a channel made in Teams
 * first becomes an AV campaign (a new MBA, no plan yet) linked to that
 * channel. The client comes from the Team and can't be changed; the name is
 * only a suggestion. Switch campaign_shell_create. Nothing in Teams changes.
 */
import { failureText } from "@/lib/http/readApiError"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { DateInput } from "@/components/ui/date-input"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuthContext } from "@/contexts/AuthContext"
import { suggestedCampaignName } from "@/lib/campaignSetup/validate"
import { fetchClientsList } from "@/lib/clients/fetchClientsList"
import { getClientDisplayName } from "@/lib/clients/slug"
import type { UnmatchedFolder } from "@/lib/m365/links/match"

type ClientRow = { id?: number; mbaidentifier?: string | null } & Record<string, unknown>

export function CreateCampaignFromChannel({ f, onDone }: { f: UnmatchedFolder; onDone: () => void }) {
  const { user } = useAuthContext()
  const [open, setOpen] = useState(false)
  const [client, setClient] = useState<{ id: number; name: string } | null | undefined>(undefined)
  const [name, setName] = useState(suggestedCampaignName(f.channel?.displayName ?? f.folder.name))
  const [start, setStart] = useState("")
  const [end, setEnd] = useState("")
  const [lead, setLead] = useState("")
  const [responseDue, setResponseDue] = useState("")
  const [tasks, setTasks] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<{ mba: string; url: string; linked: boolean; warnings: string[] } | null>(null)
  const requestId = useRef<string>(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "")

  useEffect(() => {
    if (!open || client !== undefined) return
    if (!lead && user?.email) setLead(String(user.email).toLowerCase())
    void fetchClientsList<ClientRow>().then((r) => {
      const row = r.ok ? r.data.find((c) => String(c.mbaidentifier ?? "").trim().toLowerCase() === f.code) : undefined
      setClient(row && typeof row.id === "number" ? { id: row.id, name: getClientDisplayName(row) || f.code } : null)
    })
  }, [open, client, f.code, lead, user?.email])

  async function create() {
    if (!client) return
    setBusy(true)
    setError(null)
    const res = await fetch("/api/campaigns/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: requestId.current,
        clientId: client.id,
        campaignName: name,
        start,
        end,
        accountLead: lead,
        responseDue,
        makeTasks: tasks,
        fromChannel: {
          clientCode: f.code,
          teamId: f.teamId,
          channelId: f.channel?.id ?? null,
          driveId: f.folder.driveId || null,
          itemId: f.folder.id,
          name: f.folder.name,
          webUrl: f.folder.webUrl,
          channelWebUrl: f.channel?.webUrl ?? null,
        },
      }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { error?: string; ref?: string; mba?: string; linked?: boolean; campaignPageUrl?: string; warnings?: string[] }
    setBusy(false)
    if (!res?.ok || !b.mba) return setError(failureText({ message: b.error ?? "The campaign couldn't be made. Try again.", ref: b.ref }))
    setMade({ mba: b.mba, url: b.campaignPageUrl ?? `/mediaplans/mba/${encodeURIComponent(b.mba)}`, linked: b.linked === true, warnings: b.warnings ?? [] })
  }

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next && made) onDone()
  }

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Create campaign from this channel
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create a campaign from {f.channel?.displayName ?? f.folder.name}</DialogTitle>
            <DialogDescription>
              AV makes a new campaign with its own MBA number and no plan yet, and links it to this channel and folder. The channel and
              folder keep their names; nothing in Teams is changed.
            </DialogDescription>
          </DialogHeader>
          {made ? (
            <div className="space-y-2 text-sm">
              <p>
                {made.linked ? `Made ${made.mba} and linked it to this channel.` : `Made ${made.mba}, but it is not linked to this channel yet.`}{" "}
                <Link className="underline underline-offset-4" href={made.url}>
                  Open the campaign
                </Link>
              </p>
              {made.warnings.map((w) => (
                <p key={w} className="text-tone-attention-fg">{w}</p>
              ))}
            </div>
          ) : (
            <div className="grid gap-3 text-sm">
              <p>
                <span className="text-muted-foreground">Client: </span>
                {client === undefined ? "Loading…" : client ? `${client.name} (${f.code})` : `No AV client has the code ${f.code}.`}
              </p>
              <div className="space-y-1">
                <Label htmlFor={`n-${f.folder.id}`}>Campaign name</Label>
                <Input id={`n-${f.folder.id}`} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor={`s-${f.folder.id}`}>Start</Label>
                  <DateInput id={`s-${f.folder.id}`} value={start} onValueChange={(v) => setStart(v)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`e-${f.folder.id}`}>End</Label>
                  <DateInput id={`e-${f.folder.id}`} value={end} onValueChange={(v) => setEnd(v)} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor={`l-${f.folder.id}`}>Account lead</Label>
                  <Input id={`l-${f.folder.id}`} value={lead} onChange={(e) => setLead(e.target.value)} placeholder="name@assembledmedia.com.au" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`r-${f.folder.id}`}>Response due</Label>
                  <DateInput id={`r-${f.folder.id}`} value={responseDue} onValueChange={(v) => setResponseDue(v)} />
                </div>
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={tasks} onChange={(e) => setTasks(e.target.checked)} />
                Make the campaign tasks (leave off for a campaign already under way)
              </label>
              {error ? <p className="text-destructive">{error}</p> : null}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            {made ? null : (
              <Button variant="action" onClick={() => void create()} disabled={busy || !client || !name.trim() || !start || !end || !lead.trim()}>
                {busy ? "Making…" : "Create campaign"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
