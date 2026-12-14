"use client"

/**
 * Campaign path phase B: "11 of 13 folders" for a linked campaign, and Add
 * missing folders, which first lists the exact names it will make. AV never
 * renames a near-miss folder; the person can rename it by hand instead.
 * Switch m365_campaign_create. `auto` reads on load; otherwise on a press.
 * With m365_campaign_audit on as well, the Teams audit (rename and add, on
 * Fix) shows here instead.
 */
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { CampaignTeamsAudit } from "@/components/m365/CampaignTeamsAudit"
import { clientFeatureOn } from "@/lib/features/client"

type Check = { total: number; have: number; missing: string[] }

export function CampaignFolderCheck({ mba, auto = true }: { mba: string; auto?: boolean }) {
  if (!clientFeatureOn("m365_campaign_create")) return null
  return clientFeatureOn("m365_campaign_audit") ? <CampaignTeamsAudit mba={mba} auto={auto} /> : <FolderCount mba={mba} auto={auto} />
}

function FolderCount({ mba, auto }: { mba: string; auto: boolean }) {
  const [check, setCheck] = useState<Check | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    setBusy(true)
    const res = await fetch(`/api/admin/m365-links/campaign-folders?mba=${encodeURIComponent(mba)}`).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as Partial<Check> & { error?: string }
    setBusy(false)
    if (!res?.ok || b.total == null) return setMessage(b.error ?? "Could not count the folders.")
    setCheck({ total: b.total, have: b.have ?? 0, missing: b.missing ?? [] })
  }, [mba])

  useEffect(() => {
    if (auto) void load()
  }, [auto, load])

  async function add() {
    if (!check) return
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/campaign-folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mba, names: check.missing }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { made?: string[]; error?: string }
    setBusy(false)
    setConfirming(false)
    setMessage(res?.ok ? `Made ${b.made?.length ?? 0} folder(s).` : (b.error ?? "Could not add the folders."))
    void load()
  }

  if (!check) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {auto ? (busy ? "Counting folders…" : null) : (
          <Button size="sm" variant="ghost" onClick={() => void load()} disabled={busy}>
            {busy ? "Counting…" : "Check folders"}
          </Button>
        )}
        {message}
      </span>
    )
  }
  return (
    <div className="space-y-1 text-sm">
      <p className={check.missing.length ? "text-tone-attention-fg" : "text-muted-foreground"}>
        {check.have} of {check.total} folders
        {check.missing.length ? (
          confirming ? null : (
            <Button size="sm" variant="ghost" className="ml-2" onClick={() => setConfirming(true)}>
              Add missing folders
            </Button>
          )
        ) : null}
      </p>
      {confirming ? (
        <div className="space-y-2 rounded-card border border-border p-3">
          <p>AV will make these folders and nothing else. A folder with a near-miss name is not renamed; rename it by hand instead if you prefer.</p>
          <ul className="list-disc pl-5">
            {check.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button size="sm" variant="action" onClick={() => void add()} disabled={busy}>
              {busy ? "Making…" : `Make ${check.missing.length} folder(s)`}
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
