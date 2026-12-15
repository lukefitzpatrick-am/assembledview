"use client"

/**
 * The one picker for linking AV records to Microsoft 365 (clients, campaigns,
 * New business). Presentational: the caller loads the items and does the
 * link. Search filters by name and detail; best matches come first; items
 * already linked are shown, greyed, with what they are linked to. Opens on
 * a press, so nothing is read from Microsoft until someone asks.
 */
import { useId, useMemo, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export type PickItem = { id: string; name: string; detail?: string; best?: boolean; linkedTo?: string | null; href?: string }

export function LinkPicker({
  title,
  intro,
  searchLabel,
  load,
  onPick,
  pickLabel = "Link",
  openLabel,
  extra,
  emptyText = "Nothing to link.",
}: {
  title: string
  intro?: string
  searchLabel: string
  load: () => Promise<PickItem[] | { error: string }>
  /** Null when it worked, else the reason in plain words. */
  onPick: (item: PickItem) => Promise<string | null>
  pickLabel?: string
  /** The button that opens the picker; defaults to the title. */
  openLabel?: string
  extra?: ReactNode
  emptyText?: string
}) {
  const [items, setItems] = useState<PickItem[] | null>(null)
  const [q, setQ] = useState("")
  const [pick, setPick] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const group = useId()

  async function read() {
    setBusy(true)
    setMessage(null)
    const r = await load().catch(() => ({ error: "Could not read Microsoft 365." }))
    setBusy(false)
    if (!Array.isArray(r)) return setMessage(r.error)
    setItems(r)
    const only = r.filter((i) => i.best && !i.linkedTo)
    setPick(only.length === 1 ? only[0].id : "")
  }

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const hit = (i: PickItem) => words.every((w) => `${i.name} ${i.detail ?? ""}`.toLowerCase().includes(w))
    const rank = (i: PickItem) => (i.linkedTo ? 2 : i.best ? 0 : 1)
    return (items ?? []).filter(hit).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  }, [items, q])

  if (!open) {
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setOpen(true)
          void read()
        }}
      >
        {openLabel ?? title}
      </Button>
    )
  }

  async function link() {
    const item = items?.find((i) => i.id === pick)
    if (!item) return
    setBusy(true)
    setMessage(null)
    const err = await onPick(item).catch(() => "Could not link.")
    setBusy(false)
    if (err) setMessage(err)
  }

  return (
    <fieldset className="space-y-2 rounded-card border border-border bg-card p-3 text-sm">
      <legend className="px-1 font-medium text-foreground">{title}</legend>
      {intro ? <p className="text-muted-foreground">{intro}</p> : null}
      {items === null ? (
        <p className="text-muted-foreground" role="status">
          {busy ? "Reading Microsoft 365…" : null}
        </p>
      ) : (
        <>
          <Input aria-label={searchLabel} placeholder={searchLabel} value={q} onChange={(e) => setQ(e.target.value)} className="h-9" />
          {shown.length === 0 ? (
            <p className="text-muted-foreground">{items.length ? "No match. Try fewer words." : emptyText}</p>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto" aria-label={title}>
              {shown.map((i, n) => (
                <li key={i.id}>
                  {i.best && !i.linkedTo && (n === 0 || !shown[n - 1].best) ? <p className="pt-1 text-xs font-medium text-muted-foreground">Best match</p> : null}
                  {!i.best && !i.linkedTo && n > 0 && shown[n - 1].best ? <p className="pt-1 text-xs font-medium text-muted-foreground">Others</p> : null}
                  {i.linkedTo && (n === 0 || !shown[n - 1].linkedTo) ? <p className="pt-1 text-xs font-medium text-muted-foreground">Already linked</p> : null}
                  <label className={`flex items-start gap-2 ${i.linkedTo ? "text-muted-foreground" : ""}`}>
                    <input type="radio" name={group} className="mt-1" disabled={Boolean(i.linkedTo)} checked={pick === i.id} onChange={() => setPick(i.id)} />
                    <span>
                      {i.name}
                      {i.detail ? <span className="text-muted-foreground"> · {i.detail}</span> : null}
                      {i.linkedTo ? <span> · linked to {i.linkedTo}</span> : null}
                      {i.href ? (
                        <a href={i.href} target="_blank" rel="noreferrer" className="ml-2 text-primary underline-offset-4 hover:underline">
                          Open
                        </a>
                      ) : null}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {message ? (
        <p className="text-muted-foreground" role="alert">
          {message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="action" onClick={() => void link()} disabled={busy || !shown.some((i) => i.id === pick)}>
          {busy && items ? "Linking…" : pickLabel}
        </Button>
        {extra}
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </fieldset>
  )
}
