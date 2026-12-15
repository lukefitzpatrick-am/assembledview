"use client"

/**
 * Campaign edit page: Open folder / Open in Teams when the campaign is linked.
 * With m365_campaign_create on and no link yet: Set up in Teams (phase 1),
 * which makes the channel and folders and adds the people picked. A set-up
 * that failed part way shows the reason and Retry, which finishes it.
 * Phase B: a linked campaign shows "11 of 13 folders" (CampaignFolderCheck);
 * a name clash offers Link this channel instead. With m365_campaign_audit,
 * the dialog also offers Link an existing channel or folder, and a linked
 * campaign shows the Teams audit in place of the folder count. A campaign in zz Previous
 * Campaigns (m365_previous_campaigns) shows where it went and Move back instead. The Campaigns list passes
 * `known` (the link from its one list read) so no row reads on its own.
 */
import { useCallback, useEffect, useState } from "react"
import { fileHeldBriefs } from "@/components/campaignSetup/fileHeldBriefs"
import { CampaignFolderCheck } from "@/components/m365/CampaignFolderCheck"
import { CampaignMovedNotice, type CampaignMoved } from "@/components/m365/CampaignMovedNotice"
import { LinkExistingChannelButton } from "@/components/m365/LinkExistingChannelButton"
import { LinkExistingFolderPicker } from "@/components/m365/LinkExistingFolderPicker"
import { M365OpenLinks } from "@/components/m365/M365OpenLinks"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { clientFeatureOn } from "@/lib/features/client"

type Link = { webUrl: string; channelWebUrl: string | null; status?: string; lastError?: string | null; name?: string; moved?: CampaignMoved | null }

export function CampaignM365Links({
  mbaNumber,
  known,
  onChanged,
  folderCheck = true,
}: {
  mbaNumber: string
  /** The link as the caller already read it (null = none); skips this component's own read. */
  known?: Link | null
  /** Called after a set-up or link, so the caller can read its links again. */
  onChanged?: () => void
  folderCheck?: boolean
}) {
  const [link, setLink] = useState<Link | null | undefined>(known === undefined ? undefined : known)
  const [clash, setClash] = useState(false)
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
    if (known === undefined) void load()
  }, [load, known])

  useEffect(() => {
    if (!open) return
    // Prefill the campaign team with the person setting it up.
    fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/follow`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { me?: string } | null) => {
        if (b?.me) setPeople((p) => p || b.me!)
      })
      .catch(() => {})
  }, [open, mbaNumber])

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
      setClash(res?.status === 409 && /already in this client's Team/.test(body.error ?? ""))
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
    fileBriefsIfHeld()
  }

  /** A campaign made by Create campaign may hold brief files: file them now it is linked (a 404 means none). */
  function fileBriefsIfHeld() {
    if (clientFeatureOn("campaign_shell_create")) void fileHeldBriefs(mbaNumber).catch(() => null)
  }

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next && done) {
      setDone(false)
      setMessage(null)
      setClash(false)
      void load()
      onChanged?.()
    }
  }

  if (link === undefined) return null
  if (link && (link.status ?? "ready") === "ready") {
    return (
      <>
        <M365OpenLinks link={link} folderLabel="Open folder" />
        {link.moved ? (
          <CampaignMovedNotice
            mba={mbaNumber}
            moved={link.moved}
            onChanged={() => {
              void load()
              onChanged?.()
            }}
          />
        ) : folderCheck ? (
          <CampaignFolderCheck mba={mbaNumber} />
        ) : null}
      </>
    )
  }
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
          {!failed && !done ? (
            <LinkExistingFolderPicker
              mba={mbaNumber}
              onLinked={(name) => {
                // No brief filing here: the audit's Fix files held briefs once 01. Brief is in place.
                setMessage(`Linked to "${name}". Nothing in Teams was changed. Close this to see the Teams audit.`)
                setDone(true)
              }}
            />
          ) : null}
          {clash && !done ? (
            <LinkExistingChannelButton
              mba={mbaNumber}
              onLinked={() => {
                setMessage("Linked to the existing channel. Nothing in Teams was changed.")
                setDone(true)
                fileBriefsIfHeld()
              }}
            />
          ) : null}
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
