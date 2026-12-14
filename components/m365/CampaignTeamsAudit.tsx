"use client"

/**
 * Teams audit for a linked campaign (switch m365_campaign_audit, Q420): the
 * channel name against "Campaign Name - MBA Number" and each template folder
 * as OK, Rename or Add. Nothing changes until the person ticks changes and
 * presses Fix. Folders outside the template are listed and left alone.
 * `auto` reads on load; otherwise on a press.
 */
import { useCallback, useEffect, useState } from "react"
import { fileHeldBriefs } from "@/components/campaignSetup/fileHeldBriefs"
import { Button } from "@/components/ui/button"
import { clientFeatureOn } from "@/lib/features/client"
import type { AuditFolder, CampaignAudit } from "@/lib/m365/links/audit"

type Change = { key: string; label: string; kind: "channel" | "rename" | "add"; name: string; fromId?: string }

function changesOf(a: CampaignAudit): Change[] {
  const out: Change[] = []
  if (a.channel.rename) out.push({ key: "channel", kind: "channel", name: a.channel.expected, label: `Rename the channel "${a.channel.current}" to "${a.channel.expected}"` })
  for (const f of a.folders as AuditFolder[]) {
    if (f.kind === "rename") out.push({ key: `r:${f.fromId}:${f.name}`, kind: "rename", name: f.name, fromId: f.fromId, label: `Rename folder "${f.from}" to "${f.name}"` })
    if (f.kind === "add") out.push({ key: `a:${f.name}`, kind: "add", name: f.name, label: `Add folder "${f.name}"` })
  }
  return out
}

export function CampaignTeamsAudit({ mba, auto = true }: { mba: string; auto?: boolean }) {
  const [audit, setAudit] = useState<CampaignAudit | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    setBusy(true)
    const res = await fetch(`/api/admin/m365-links/campaign-folders?audit=1&mba=${encodeURIComponent(mba)}`).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as Partial<CampaignAudit> & { error?: string }
    setBusy(false)
    if (!res?.ok || !b.channel || !b.folders) {
      setMessage(b.error ?? "Could not check Teams.")
      return null
    }
    const a = { channel: b.channel, folders: b.folders, extras: b.extras ?? [] }
    setAudit(a)
    // Nothing starts ticked (Q420): the person picks each change.
    setTicked(new Set())
    return a
  }, [mba])

  useEffect(() => {
    if (auto) void load()
  }, [auto, load])

  async function fix(changes: Change[]) {
    const picked = changes.filter((c) => ticked.has(c.key))
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/campaign-folders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mba,
        fix: {
          channelTo: picked.find((c) => c.kind === "channel")?.name ?? null,
          renames: picked.filter((c) => c.kind === "rename").map((c) => ({ fromId: c.fromId, name: c.name })),
          adds: picked.filter((c) => c.kind === "add").map((c) => c.name),
        },
      }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { done?: string[]; note?: string | null; error?: string }
    setBusy(false)
    setOpen(false)
    setMessage(res?.ok ? [`Done: ${b.done?.length ? b.done.join("; ") : "nothing needed"}.`, b.note].filter(Boolean).join(" ") : (b.error ?? "Could not fix."))
    const after = await load()
    // A campaign made by Create campaign may hold brief files: file them once 01. Brief is in place, so filing
    // never makes a second "01. Brief" beside a near miss (BRIEF_FOLDER in briefFiles.server.ts; a 404 means none held).
    if (res?.ok && clientFeatureOn("campaign_shell_create") && after?.folders.some((f) => f.kind === "ok" && f.name === "01. Brief")) {
      void fileHeldBriefs(mba).catch(() => null)
    }
  }

  if (!audit) {
    return (
      <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {auto ? (busy ? "Checking the channel and folders…" : null) : (
          <Button size="sm" variant="ghost" onClick={() => void load()} disabled={busy}>
            {busy ? "Checking…" : "Check Teams"}
          </Button>
        )}
        {message}
      </span>
    )
  }

  const changes = changesOf(audit)
  const ok = audit.folders.filter((f) => f.kind === "ok").length
  return (
    <div className="space-y-1 text-sm">
      <p className={changes.length ? "text-tone-attention-fg" : "text-muted-foreground"}>
        {changes.length ? `Teams audit: ${changes.length} change(s) to match the standard` : "Channel name and folders match the standard"} ({ok} of{" "}
        {audit.folders.length} folders)
        {changes.length && !open ? (
          <Button size="sm" variant="ghost" className="ml-2" onClick={() => setOpen(true)}>
            Review and fix
          </Button>
        ) : null}
      </p>
      {!audit.channel.hasChannel && audit.channel.differs ? (
        <p className="text-muted-foreground">Linked to a folder with no channel, so AV can&apos;t rename it. Standard name: {audit.channel.expected}.</p>
      ) : null}
      {open ? (
        <div className="space-y-2 rounded-card border border-border p-3">
          <p>AV changes only what you tick. Nothing is moved or deleted.</p>
          <ul className="space-y-1">
            {changes.map((c) => (
              <li key={c.key}>
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={ticked.has(c.key)}
                    onChange={(e) =>
                      setTicked((prev) => {
                        const next = new Set(prev)
                        if (e.target.checked) next.add(c.key)
                        else next.delete(c.key)
                        return next
                      })
                    }
                  />
                  <span>{c.label}</span>
                </label>
              </li>
            ))}
          </ul>
          {audit.channel.rename ? (
            <p className="text-muted-foreground">Teams renames the channel&apos;s folder by itself a minute or so after the channel.</p>
          ) : null}
          {audit.extras.length ? <p className="text-muted-foreground">Left as they are: {audit.extras.join(", ")}.</p> : null}
          <div className="flex gap-2">
            <Button size="sm" variant="action" onClick={() => void fix(changes)} disabled={busy || ticked.size === 0}>
              {busy ? "Fixing…" : `Fix ${changes.filter((c) => ticked.has(c.key)).length}`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {message ? <p className="text-muted-foreground" role="status">{message}</p> : null}
    </div>
  )
}
