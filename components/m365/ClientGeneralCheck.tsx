"use client"

/**
 * Client hub (switch m365_client_general_check, Q499): "6 of 8 General
 * folders" for a linked client. Missing ones are listed with a tick each;
 * AV makes only the ticked ones. Nothing is ticked first, and the client's own
 * extra folders are never renamed, moved or removed.
 */
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { clientFeatureOn } from "@/lib/features/client"

type Check = { total: number; have: number; missing: string[] }

export function ClientGeneralCheck({ code }: { code: string }) {
  if (!clientFeatureOn("m365_client_general_check")) return null
  return <GeneralCount code={code} />
}

function GeneralCount({ code }: { code: string }) {
  const [check, setCheck] = useState<Check | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/m365-links/client-general?code=${encodeURIComponent(code)}`).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as Partial<Check> & { error?: string }
    if (!res?.ok || b.total == null) return setMessage(b.error ?? "Could not check the General folders.")
    setCheck({ total: b.total, have: b.have ?? 0, missing: b.missing ?? [] })
    setPicked(new Set())
  }, [code])

  useEffect(() => {
    void load()
  }, [load])

  async function add() {
    setBusy(true)
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/client-general", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, names: [...picked] }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { made?: string[]; error?: string }
    setBusy(false)
    setOpen(false)
    setMessage(res?.ok ? `Made ${b.made?.length ?? 0} folder(s) in General.` : (b.error ?? "Could not add the folders."))
    void load()
  }

  if (!check) return message ? <span className="text-sm text-muted-foreground">{message}</span> : null
  return (
    <div className="space-y-1 text-sm">
      <p className={check.missing.length ? "text-tone-attention-fg" : "text-muted-foreground"}>
        {check.have} of {check.total} General folders
        {check.missing.length && !open ? (
          <Button size="sm" variant="ghost" className="ml-2" onClick={() => setOpen(true)}>
            Add missing
          </Button>
        ) : null}
      </p>
      {open ? (
        <div className="space-y-2 rounded-card border border-border p-3">
          <p>Tick the folders to make in General. Nothing else changes.</p>
          {check.missing.map((m) => (
            <label key={m} className="flex items-center gap-2">
              <Checkbox
                checked={picked.has(m)}
                onCheckedChange={(on) =>
                  setPicked((p) => {
                    const next = new Set(p)
                    if (on === true) next.add(m)
                    else next.delete(m)
                    return next
                  })
                }
              />
              {m}
            </label>
          ))}
          <div className="flex gap-2">
            <Button size="sm" variant="action" onClick={() => void add()} disabled={busy || picked.size === 0}>
              {busy ? "Making…" : `Add ${picked.size} folder(s)`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      {message ? <p className="text-muted-foreground">{message}</p> : null}
    </div>
  )
}
