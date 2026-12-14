"use client"

/**
 * "Link an existing channel or folder" (switch m365_campaign_audit): the
 * client's top folders not linked to anything, campaign-number matches first,
 * each with its channel when one has the same name. Linking changes nothing
 * in Teams; the Teams audit then shows what would bring it to the standard.
 */
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { clientFeatureOn } from "@/lib/features/client"

type Candidate = { itemId: string; name: string; webUrl: string; channelId: string | null; mbaMatch: boolean }

export function LinkExistingFolderPicker({ mba, onLinked }: { mba: string; onLinked: (name: string) => void }) {
  const [list, setList] = useState<Candidate[] | null>(null)
  const [pick, setPick] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  if (!clientFeatureOn("m365_campaign_audit")) return null

  async function load() {
    setBusy(true)
    setMessage(null)
    const res = await fetch(`/api/admin/m365-links/campaign?mba=${encodeURIComponent(mba)}`).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { candidates?: Candidate[]; error?: string }
    setBusy(false)
    if (!res?.ok || !b.candidates) return setMessage(b.error ?? "Could not read the client's Team.")
    setList(b.candidates)
    setPick(b.candidates[0]?.mbaMatch ? b.candidates[0].itemId : "")
    if (b.candidates.length === 0) setMessage("No unlinked folders in this client's Team.")
  }

  async function link() {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/campaign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mba, action: "link_pick", itemId: pick }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { name?: string; error?: string }
    setBusy(false)
    if (res?.ok) return onLinked(b.name ?? "")
    setMessage(b.error ?? "Could not link the folder.")
  }

  if (!list) {
    return (
      <div className="space-y-1 text-sm">
        <Button size="sm" variant="ghost" onClick={() => void load()} disabled={busy}>
          {busy ? "Reading the Team…" : "Link an existing channel or folder"}
        </Button>
        {message ? <p className="text-muted-foreground">{message}</p> : null}
      </div>
    )
  }
  return (
    <fieldset className="space-y-2 rounded-card border border-border p-3 text-sm">
      <legend className="px-1 font-medium">Link an existing channel or folder</legend>
      <p className="text-muted-foreground">Nothing in Teams changes when you link. AV then checks the name and folders, and you choose what to fix.</p>
      <div className="max-h-60 space-y-1 overflow-y-auto">
        {list.map((c) => (
          <label key={c.itemId} className="flex items-start gap-2">
            <input type="radio" name={`link-pick-${mba}`} className="mt-1" checked={pick === c.itemId} onChange={() => setPick(c.itemId)} />
            <span>
              {c.name}
              <span className="text-muted-foreground">
                {c.channelId ? " (channel and folder)" : " (folder only)"}
                {c.mbaMatch ? ", has this campaign's number" : ""}
              </span>
            </span>
          </label>
        ))}
      </div>
      {message ? <p className="text-muted-foreground">{message}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" variant="action" onClick={() => void link()} disabled={busy || !pick}>
          {busy ? "Linking…" : "Link"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setList(null)}>
          Cancel
        </Button>
      </div>
    </fieldset>
  )
}
