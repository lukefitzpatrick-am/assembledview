"use client"

import Link from "next/link"
import { useEffect, useId, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatMoney } from "@/lib/format/money"
import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import type { RelabelPreview } from "@/lib/pacing/relabel/shared/types"
import { relabelsHref } from "@/lib/pacing/relabel/shared/relabelPageUrl"

type PlanLine = { lineItemId: string; channel: string; platform: string }

/**
 * Link an unmatched name to its plan line where it is shown (Luke 15 Dec:
 * fix naming and matching in the page). The same preview and apply as the
 * relabel page (`/api/pacing/relabels/*`), for all of the name's delivery.
 * Date ranges and client aliases stay on the full relabel page, linked below.
 */
export function LinkNameDialog({
  name, onClose, onLinked,
}: {
  name: UnmappedDeliveryRow | null
  onClose: () => void
  onLinked: (n: UnmappedDeliveryRow, lineItemId: string) => void
}) {
  const ids = { mba: useId(), line: useId(), list: useId(), error: useId() }
  const [mba, setMba] = useState("")
  const [lineId, setLineId] = useState("")
  const [lines, setLines] = useState<PlanLine[]>([])
  const [preview, setPreview] = useState<RelabelPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!name) return
    // A client stem from the campaign name comes in upper case; only a real MBA loads lines.
    setMba(name.suggestion.mba && name.suggestion.mba === name.suggestion.mba.toLowerCase() ? name.suggestion.mba : "")
    setLineId(name.suggestion.kind === "relabel" ? name.suggestion.lineItemId ?? "" : "")
    setPreview(null)
    setError(null)
  }, [name])

  useEffect(() => {
    const m = mba.trim()
    setLines([])
    // An MBA is letters or digits then three digits; the campaign read is heavy, so wait for typing to stop.
    if (!/^[a-z][a-z0-9]*\d{3}$/i.test(m)) return
    let live = true
    const timer = setTimeout(() => {
      fetch(`/api/pacing/campaign/${encodeURIComponent(m)}`, { credentials: "include" })
        .then((r) => (r.ok ? r.json() : { lines: [] }))
        .then((j: { lines?: PlanLine[] }) => live && setLines((j.lines ?? []).map((l) => ({ lineItemId: l.lineItemId, channel: l.channel, platform: l.platform }))))
        .catch(() => live && setLines([]))
    }, 400)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [mba])

  const body = () => ({ channel: name!.channel, platformEntityId: name!.platformEntityId, lineItemId: lineId.trim(), dateFrom: null, dateTo: null })

  async function check() {
    if (!name || !lineId.trim()) return setError("Enter the plan line id.")
    setBusy(true)
    setError(null)
    try {
      const r = await fetch("/api/pacing/relabels/preview", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body()) })
      const j = (await r.json()) as { preview?: RelabelPreview; message?: string; error?: string }
      if (!r.ok || !j.preview) throw new Error(j.message || j.error || `HTTP ${r.status}`)
      setPreview(j.preview)
    } catch (e) {
      setPreview(null)
      setError(e instanceof Error ? e.message : "The check failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  async function link() {
    if (!name || !preview) return
    setBusy(true)
    setError(null)
    try {
      const r = await fetch("/api/pacing/relabels/apply", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        // The warnings were shown above the Link button.
        body: JSON.stringify({ ...body(), reason: "Linked on Data quality > Sources", acknowledgeWarnings: true, saveAsRequest: false }),
      })
      const j = (await r.json()) as { message?: string; error?: string }
      if (!r.ok) throw new Error(j.message || j.error || `HTTP ${r.status}`)
      onLinked(name, lineId.trim().toLowerCase())
    } catch (e) {
      setError(e instanceof Error ? e.message : "The link failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const blocked = (preview?.blocks.length ?? 0) > 0
  const same = preview?.state === "no_change"

  return (
    <Dialog open={name != null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link to a plan line</DialogTitle>
          <DialogDescription>
            {name ? `${name.name || name.platformEntityId} (${name.channel}). ` : ""}All of its delivery moves to the line you pick, and later days follow it.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void (preview && !blocked && !same ? link() : check())
          }}
        >
          <div className="space-y-1">
            <Label htmlFor={ids.mba}>Plan (MBA number)</Label>
            <Input id={ids.mba} value={mba} onChange={(e) => { setMba(e.target.value); setPreview(null) }} autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor={ids.line}>Plan line id</Label>
            <Input
              id={ids.line}
              list={ids.list}
              value={lineId}
              autoComplete="off"
              aria-describedby={error ? ids.error : undefined}
              aria-invalid={error ? true : undefined}
              onChange={(e) => { setLineId(e.target.value); setPreview(null) }}
            />
            <datalist id={ids.list}>
              {lines.map((l) => <option key={l.lineItemId} value={l.lineItemId}>{`${l.channel} · ${l.platform}`}</option>)}
            </datalist>
            {lines.length ? <p className="text-xs text-muted-foreground">{lines.length} lines on this plan. Start typing to pick one.</p> : null}
          </div>
          {preview ? (
            <div role="status" className="space-y-1 rounded-input bg-surface-muted px-3 py-2 text-sm">
              {same ? (
                <p>Its delivery is already on {preview.lineItemId}.</p>
              ) : (
                <p>
                  {preview.daysMoving} day{preview.daysMoving === 1 ? "" : "s"} and {formatMoney(preview.spendMoving)} move to {preview.lineItemId}
                  {preview.mbaNumber ? ` on ${preview.mbaNumber}` : ""}.
                </p>
              )}
              {preview.blocks.map((b) => <p key={b.code} className="text-tone-critical-fg">Can&apos;t link: {b.message}</p>)}
              {preview.warnings.map((w) => <p key={w.code} className="text-tone-attention-fg">Check: {w.message}</p>)}
            </div>
          ) : null}
          {error ? <p id={ids.error} role="alert" className="text-sm text-tone-critical-fg">{error}</p> : null}
          <DialogFooter className="flex-wrap gap-2">
            {name ? (
              <Link
                href={relabelsHref({ mba: name.suggestion.mba, line: lineId.trim() || null, channel: name.channel, entity: name.platformEntityId })}
                className="mr-auto self-center text-sm underline underline-offset-2"
              >
                More options (date range)
              </Link>
            ) : null}
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            {preview && !blocked && !same ? (
              <Button type="submit" variant="action" disabled={busy}>{preview.warnings.length ? "Link anyway" : "Link"}</Button>
            ) : (
              <Button type="submit" variant="action" disabled={busy}>Check</Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
