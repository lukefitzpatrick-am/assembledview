"use client"

/**
 * "Link an existing channel or folder" (switch m365_campaign_audit), on the
 * shared LinkPicker: the client's top folders, campaign-number matches first,
 * each with its channel when one has the same name; folders already linked
 * say to what. If the client isn't linked to its Team yet, the client's Team
 * picker comes first (switch m365_link_picker). Linking changes nothing in
 * Teams; the Teams audit then shows what would bring it to the standard.
 */
import { useState } from "react"
import { ClientTeamPicker } from "@/components/m365/ClientTeamPicker"
import { LinkPicker, type PickItem } from "@/components/m365/LinkPicker"
import { clientFeatureOn } from "@/lib/features/client"

type Candidate = { itemId: string; name: string; webUrl: string; channelId: string | null; mbaMatch: boolean; linkedTo: string | null }

export function LinkExistingFolderPicker({ mba, onLinked }: { mba: string; onLinked: (name: string) => void }) {
  const [needsClient, setNeedsClient] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  if (!clientFeatureOn("m365_campaign_audit")) return null
  if (needsClient && clientFeatureOn("m365_link_picker")) {
    return (
      <div className="space-y-1 text-sm">
        <p className="text-muted-foreground">This client isn&apos;t linked to its Team yet. Link the client first, then pick the campaign&apos;s channel.</p>
        <ClientTeamPicker
          code={needsClient}
          onLinked={() => {
            setNeedsClient(null)
            setRound((n) => n + 1)
          }}
        />
      </div>
    )
  }
  return (
    <LinkPicker
      key={round}
      title="Link an existing channel or folder"
      intro="Nothing in Teams changes when you link. AV then checks the name and folders, and you choose what to fix."
      searchLabel="Search channels and folders"
      emptyText="No folders in this client's Team."
      load={async () => {
        const res = await fetch(`/api/admin/m365-links/campaign?mba=${encodeURIComponent(mba)}`).catch(() => null)
        const b = ((await res?.json().catch(() => null)) ?? {}) as { candidates?: Candidate[]; error?: string; clientCode?: string }
        if (!res?.ok || !b.candidates) {
          if (b.clientCode) setNeedsClient(b.clientCode)
          return { error: b.error ?? "Could not read the client's Team." }
        }
        return b.candidates.map(
          (c): PickItem => ({
            id: c.itemId,
            name: c.name,
            detail: c.channelId ? "channel and folder" : "folder only",
            best: c.mbaMatch,
            linkedTo: c.linkedTo,
            href: c.webUrl,
          }),
        )
      }}
      onPick={async (item) => {
        const res = await fetch("/api/admin/m365-links/campaign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mba, action: "link_pick", itemId: item.id }),
        }).catch(() => null)
        const b = ((await res?.json().catch(() => null)) ?? {}) as { name?: string; error?: string }
        if (!res?.ok) return b.error ?? "Could not link the folder."
        onLinked(b.name ?? item.name)
        return null
      }}
    />
  )
}
