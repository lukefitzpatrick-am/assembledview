"use client"

/**
 * zz Previous Campaigns (switch m365_previous_campaigns, Q495 and Q496): a
 * moved campaign says where its folder went and offers Move back, which puts
 * the folder back at the top of the library and unarchives the channel.
 */
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { formatDateShort } from "@/lib/format/date"

export type CampaignMoved = { at: string; by: string; fy: string; reason: string; archived: boolean; error: string | null }

const WHY: Record<string, string> = { cancelled: "cancelled", ended: "ended more than 6 months ago", person: "moved by a person" }

export function CampaignMovedNotice({ mba, moved, onChanged }: { mba: string; moved: CampaignMoved; onChanged: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function back() {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/previous-campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "back", mba }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { error?: string }
    setBusy(false)
    setConfirming(false)
    if (!res?.ok) return setMessage(b.error ?? "Could not move it back.")
    // Folder back but channel still archived: keep the warning on screen (a reload would hide this notice).
    if (b.error) return setMessage(`${b.error} Refresh the page to see the folder's new place.`)
    onChanged()
  }

  return (
    <div className="space-y-1 text-sm">
      <p className="text-muted-foreground">
        Moved to zz Previous Campaigns / {moved.fy} on {formatDateShort(moved.at)} ({WHY[moved.reason] ?? moved.reason}).
        {moved.archived ? " Its channel is archived: read only, posts kept." : " Its channel is not archived yet."}
        {confirming ? null : (
          <Button size="sm" variant="ghost" className="ml-2" onClick={() => setConfirming(true)}>
            Move back
          </Button>
        )}
      </p>
      {moved.error ? <p className="text-tone-attention-fg">{moved.error}</p> : null}
      {confirming ? (
        <div className="space-y-2 rounded-card border border-border p-3">
          <p>
            AV moves the folder back to the top of the client&apos;s library and unarchives the channel. The daily rule then leaves this
            campaign alone.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="action" onClick={() => void back()} disabled={busy}>
              {busy ? "Moving back…" : "Move back"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {message ? <p className="text-muted-foreground">{message}</p> : null}
    </div>
  )
}
