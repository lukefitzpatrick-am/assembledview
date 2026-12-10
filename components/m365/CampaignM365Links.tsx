"use client"

/**
 * Campaign edit page: Open folder / Open in Teams when the campaign is linked.
 * With m365_campaign_create on and no link yet: Set up in Teams (phase 1),
 * which makes the channel and folders and adds the people picked. A set-up
 * that failed part way shows the reason and Retry, which finishes it.
 */
import { useCallback, useEffect, useState } from "react"
import { M365OpenLinks } from "@/components/m365/M365OpenLinks"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { clientFeatureOn } from "@/lib/features/client"

type Link = { webUrl: string; channelWebUrl: string | null; status?: string; lastError?: string | null; name?: string }

export function CampaignM365Links({ mbaNumber }: { mbaNumber: string }) {
  const [link, setLink] = useState<Link | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [people, setPeople] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const canCreate = clientFeatureOn("m365_campaign_create")

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/m365-links?mba=${encodeURIComponent(mbaNumber)}`).catch(() => null)
    const body = res?.ok ? ((await res.json().catch(() => null)) as { link?: Link | null } | null) : null
    setLink(res?.ok ? (body?.link ?? null) : undefined)
  }, [mbaNumber])

  useEffect(() => {
    void load()
    // Prefill the campaign team with the person setting it up.
    fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/follow`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { me?: string } | null) => {
        if (b?.me) setPeople((p) => p || b.me!)
      })
      .catch(() => {})
  }, [load, mbaNumber])

  async function create() {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/campaign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mba: mbaNumber, people: people.split(/[\s,;]+/).filter(Boolean) }),
    }).catch(() => null)
    const body = ((await res?.json().catch(() => null)) ?? {}) as {
      error?: string
      madeFolders?: number
      reusedFolders?: number
      peopleFailed?: { email: string; error: string }[]
    }
    setBusy(false)
    if (!res?.ok) {
      setMessage(body.error ?? "The set-up failed.")
      void load()
      return
    }
    const failed = body.peopleFailed ?? []
    setMessage(
      `Done: channel and ${(body.madeFolders ?? 0) + (body.reusedFolders ?? 0)} folders ready.` +
        (failed.length ? ` Not added to the Team: ${failed.map((f) => f.email).join(", ")}. Add them in Teams.` : ""),
    )
    // Keep the result on screen; the Open buttons appear once the dialog is closed.
    setDone(true)
  }

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next && done) {
      setDone(false)
      setMessage(null)
      void load()
    }
  }

  if (link === undefined) return null
  if (link && (link.status ?? "ready") === "ready") return <M365OpenLinks link={link} folderLabel="Open folder" />
  if (!canCreate) return null
  const failed = link?.status === "failed" || link?.status === "pending"

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {failed ? "Finish Teams set-up" : "Set up in Teams"}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{failed ? "Finish setting up in Teams" : "Set up this campaign in Teams"}</DialogTitle>
            <DialogDescription>
              AV makes a channel for this campaign in the client&apos;s Team, its folder with the campaign folders inside, and adds the
              people below to the Team. They also follow the campaign in AV. Nothing that is already there is renamed, moved or deleted.
            </DialogDescription>
          </DialogHeader>
          {failed && link?.lastError ? <p className="text-sm text-muted-foreground">Last time: {link.lastError}</p> : null}
          <label className="space-y-1 text-sm">
            <span className="font-medium">Campaign team (Assembled Media addresses, separated by commas)</span>
            <Input value={people} onChange={(e) => setPeople(e.target.value)} placeholder="name@assembledmedia.com.au" />
          </label>
          {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            {done ? null : (
              <Button variant="action" onClick={create} disabled={busy}>
                {busy ? "Setting up…" : failed ? "Retry" : "Set up in Teams"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
