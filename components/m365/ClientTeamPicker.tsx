"use client"

/**
 * Link a client to its Team with the shared picker (switch m365_link_picker).
 * ClientTeamPicker starts from the client (pick a Team); TeamClientPicker
 * starts from a Team (pick an AV client). Same steps and wording both ways.
 * If the client's standard site (/sites/cli-<code>) can't be opened, the
 * person pastes the Team's site address and presses Link again.
 */
import { useRouter } from "next/navigation"
import { useState } from "react"
import { LinkPicker, type PickItem } from "@/components/m365/LinkPicker"
import { Input } from "@/components/ui/input"
import { clientFeatureOn } from "@/lib/features/client"

async function getJson(url: string) {
  const res = await fetch(url).catch(() => null)
  const b = ((await res?.json().catch(() => null)) ?? {}) as Record<string, unknown>
  return { ok: Boolean(res?.ok), b }
}

function useLink(onLinked: () => void) {
  const [site, setSite] = useState("")
  const [needsSite, setNeedsSite] = useState(false)
  async function link(code: string, teamId: string): Promise<string | null> {
    const res = await fetch("/api/admin/m365-links/client-team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, teamId, siteAddress: site.trim() || undefined }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { error?: string; needsSite?: boolean }
    if (res?.ok) {
      onLinked()
      return null
    }
    if (b.needsSite) setNeedsSite(true)
    return b.error ?? "Could not link the Team."
  }
  const siteBox = needsSite ? (
    <Input aria-label="Team's SharePoint site address" placeholder="https://…sharepoint.com/sites/…" value={site} onChange={(e) => setSite(e.target.value)} className="h-9" />
  ) : null
  return { link, siteBox }
}

/** From a client: pick its Team. Refreshes the page once linked. */
export function ClientTeamPicker({ code, onLinked }: { code: string; onLinked?: () => void }) {
  const router = useRouter()
  const { link, siteBox } = useLink(() => (onLinked ? onLinked() : router.refresh()))
  if (!clientFeatureOn("m365_link_picker")) return null
  return (
    <div className="space-y-2">
      <LinkPicker
        title="Link this client to its Team"
        openLabel="Link to Teams"
        intro="Pick the client's Team. Nothing in Teams changes."
        searchLabel="Search Teams"
        emptyText="No Teams found."
        load={async () => {
          const { ok, b } = await getJson(`/api/admin/m365-links/client-team?code=${encodeURIComponent(code)}`)
          if (!ok) return { error: String(b.error ?? "Could not read the Teams.") }
          return ((b.teams as { id: string; name: string; best: boolean; linkedTo: string | null }[]) ?? []).map((t) => ({ ...t }))
        }}
        onPick={(t) => link(code, t.id)}
      />
      {siteBox}
    </div>
  )
}

/** From a Team (Admin > M365 reconciliation): pick the AV client it belongs to. */
export function TeamClientPicker({ teamId, teamName, onLinked }: { teamId: string; teamName: string; onLinked: () => void }) {
  const { link, siteBox } = useLink(onLinked)
  return (
    <div className="space-y-2">
      <LinkPicker
        title={`Link "${teamName}" to an AV client`}
        openLabel="Link to a client"
        searchLabel="Search clients by name or code"
        emptyText="No AV clients found."
        load={async () => {
          const { ok, b } = await getJson(`/api/admin/m365-links/client-team?teamName=${encodeURIComponent(teamName)}`)
          if (!ok) return { error: String(b.error ?? "Could not read the clients.") }
          return ((b.clients as { code: string; name: string; best: boolean; linkedTo: string | null }[]) ?? []).map(
            (c): PickItem => ({ id: c.code, name: c.name, detail: c.code, best: c.best, linkedTo: c.linkedTo }),
          )
        }}
        onPick={(c) => link(c.id, teamId)}
      />
      {siteBox}
    </div>
  )
}
