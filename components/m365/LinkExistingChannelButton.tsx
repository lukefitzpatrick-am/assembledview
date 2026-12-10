"use client"

/**
 * Campaign path phase B: after Set up in Teams found a channel with the
 * campaign's name already in the client's Team, link that channel instead.
 * Nothing is made or renamed in Microsoft 365.
 */
import { useState } from "react"
import { Button } from "@/components/ui/button"

export function LinkExistingChannelButton({ mba, onLinked }: { mba: string; onLinked: () => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [choices, setChoices] = useState<{ id: string; name: string }[]>([])

  async function link(channelId?: string) {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/campaign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mba, action: "link_existing", channelId }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { error?: string; choices?: { id: string; name: string }[] }
    setBusy(false)
    if (res?.ok) return onLinked()
    setChoices(b.choices ?? [])
    setMessage(b.error ?? "Could not link the channel.")
  }

  return (
    <div className="space-y-2 text-sm">
      <Button size="sm" variant="outline" onClick={() => void link()} disabled={busy}>
        {busy ? "Linking…" : "Link this channel instead"}
      </Button>
      {choices.length ? (
        <div className="flex flex-wrap gap-2">
          {choices.map((c) => (
            <Button key={c.id} size="sm" variant="ghost" onClick={() => void link(c.id)} disabled={busy}>
              {c.name}
            </Button>
          ))}
        </div>
      ) : null}
      {message ? <p className="text-muted-foreground">{message}</p> : null}
    </div>
  )
}
