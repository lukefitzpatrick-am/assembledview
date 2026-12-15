"use client"

import Link from "next/link"
import { useEffect, useId, useState } from "react"

import { Button } from "@/components/ui/button"
import { Combobox, ComboboxModalProvider } from "@/components/ui/combobox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import type { PlanLineOption } from "@/lib/dataQuality/planLines"
import { formatMoney } from "@/lib/format/money"
import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import type { RelabelPreview } from "@/lib/pacing/relabel/shared/types"
import { relabelsHref } from "@/lib/pacing/relabel/shared/relabelPageUrl"

const SERVER_FAILED = "The server could not read this name's delivery. Try again; if it fails again, copy the red error line from the npm window and send it to Claude."

/**
 * Link an unmatched name to its plan line where it is shown (Luke 15 Dec:
 * fix naming and matching in the page). Pick the client, then the plan, then
 * one of that plan's lines for the name's media type (published versions
 * only, `/api/data-quality/plan-lines`). The same preview and apply as the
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
  const ids = { client: useId(), plan: useId(), line: useId(), detail: useId(), error: useId() }
  const [lines, setLines] = useState<PlanLineOption[] | null>(null)
  const [client, setClient] = useState("")
  const [mba, setMba] = useState("")
  const [lineId, setLineId] = useState("")
  const [preview, setPreview] = useState<RelabelPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setLines(null)
    setClient("")
    setMba("")
    setLineId("")
    setPreview(null)
    setError(null)
    if (!name) return
    let live = true
    fetch(`/api/data-quality/plan-lines?channel=${encodeURIComponent(name.channel)}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: { lines?: PlanLineOption[] }) => {
        if (!live) return
        const all = j.lines ?? []
        setLines(all)
        // Start on the suggested plan and line when the name carries them.
        const want = name.suggestion.kind === "relabel" ? name.suggestion.lineItemId?.toLowerCase() : undefined
        const hit = all.find((l) => l.lineItemId === want) ?? all.find((l) => l.mba === name.suggestion.mba?.toLowerCase())
        if (!hit) return
        setClient(hit.client)
        setMba(hit.mba)
        if (hit.lineItemId === want) setLineId(hit.lineItemId)
      })
      .catch(() => live && (setLines([]), setError("The plan lines didn't load. Close and try again.")))
    return () => {
      live = false
    }
  }, [name])

  const all = lines ?? []
  const clientOptions = [...new Set(all.map((l) => l.client))].map((c) => ({ value: c, label: c }))
  const planOptions = [...new Map(all.filter((l) => l.client === client).map((l) => [l.mba, l])).values()].map((l) => ({
    value: l.mba,
    label: `${l.mba.toUpperCase()} · ${l.campaignName ?? "No campaign name"}${l.startDate ? ` (${l.startDate} to ${l.endDate ?? "?"})` : ""}`,
  }))
  const lineOptions = all.filter((l) => l.mba === mba).map((l) => ({
    value: l.lineItemId,
    label: [l.lineItemId, l.platform, l.publisher, l.site, l.market, l.buyingDemo, l.buyType?.toUpperCase()].filter(Boolean).join(" · "),
    description: l.targeting ?? undefined,
  }))
  const picked = lineOptions.find((o) => o.value === lineId)

  const body = () => ({ channel: name!.channel, platformEntityId: name!.platformEntityId, lineItemId: lineId.trim(), dateFrom: null, dateTo: null })

  async function check() {
    if (!name || !lineId.trim()) return setError("Pick the plan line.")
    setBusy(true)
    setError(null)
    try {
      const r = await fetch("/api/pacing/relabels/preview", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body()) })
      const j = (await r.json()) as { preview?: RelabelPreview; message?: string; error?: string }
      if (!r.ok || !j.preview) throw new Error(j.message || (j.error === "internal_error" ? SERVER_FAILED : j.error) || `HTTP ${r.status}`)
      setPreview(j.preview)
    } catch (e) {
      setPreview(null)
      setError(e instanceof Error ? e.message : "The check failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  async function link() {
    if (!name || !preview || preview.lineItemId.toLowerCase() !== lineId.trim().toLowerCase()) return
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
      if (!r.ok) throw new Error(j.message || (j.error === "internal_error" ? SERVER_FAILED : j.error) || `HTTP ${r.status}`)
      onLinked(name, lineId.trim().toLowerCase())
    } catch (e) {
      setError(e instanceof Error ? e.message : "The link failed. Try again.")
    } finally {
      setBusy(false)
    }
  }

  // A preview counts only for the line still picked.
  const shown = preview && preview.lineItemId.toLowerCase() === lineId.trim().toLowerCase() ? preview : null
  const blocked = (shown?.blocks.length ?? 0) > 0
  const same = shown?.state === "no_change"

  return (
    <Dialog open={name != null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Link to a plan line</DialogTitle>
          <DialogDescription>
            {name ? `${name.name || name.platformEntityId} (${name.channel}). ` : ""}All of its delivery moves to the line you pick, and later days follow it.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="min-w-0 space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void (shown && !blocked && !same ? link() : check())
          }}
        >
          <ComboboxModalProvider>
            <div className="space-y-1">
              <Label htmlFor={ids.client}>Client</Label>
              <Combobox
                id={ids.client}
                className="min-w-0"
                buttonClassName="min-w-0"
                options={clientOptions}
                value={client}
                onValueChange={(v) => { setClient(v); setMba(""); setLineId(""); setPreview(null) }}
                placeholder={lines ? "Pick the client" : "Loading clients"}
                searchPlaceholder="Search clients"
                emptyText="No client has a published line for this media type."
                disabled={!lines || busy}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={ids.plan}>Plan</Label>
              <Combobox
                id={ids.plan}
                className="min-w-0"
                buttonClassName="min-w-0"
                options={planOptions}
                value={mba}
                onValueChange={(v) => { setMba(v); setLineId(""); setPreview(null) }}
                placeholder="Pick the plan"
                searchPlaceholder="Search MBA or campaign"
                emptyText="No published plan for this client."
                disabled={!client || busy}
                preserveOrder
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={ids.line}>Plan line</Label>
              <Combobox
                id={ids.line}
                className="min-w-0"
                buttonClassName="min-w-0"
                options={lineOptions}
                value={lineId}
                onValueChange={(v) => { setLineId(v); setPreview(null); setError(null) }}
                placeholder="Pick the line"
                searchPlaceholder="Search line id, publisher, market or targeting"
                emptyText="No line on this plan for this media type."
                disabled={!mba || busy}
                preserveOrder
                aria-describedby={[picked ? ids.detail : null, error ? ids.error : null].filter(Boolean).join(" ") || undefined}
                aria-invalid={error ? true : undefined}
              />
              {picked ? (
                <p id={ids.detail} className="text-xs text-muted-foreground">
                  {picked.label}
                  {picked.description ? <><br />Targeting: {picked.description}</> : null}
                </p>
              ) : null}
            </div>
          </ComboboxModalProvider>
          {shown ? (
            <div role="status" className="space-y-1 rounded-input bg-surface-muted px-3 py-2 text-sm">
              {same ? (
                <p>Its delivery is already on {shown.lineItemId}.</p>
              ) : (
                <p>
                  {shown.daysMoving} day{shown.daysMoving === 1 ? "" : "s"} and {formatMoney(shown.spendMoving)} move to {shown.lineItemId}
                  {shown.mbaNumber ? ` on ${shown.mbaNumber}` : ""}.
                </p>
              )}
              {shown.blocks.map((b) => <p key={b.code} className="text-tone-critical-fg">Can&apos;t link: {b.message}</p>)}
              {shown.warnings.map((w) => <p key={w.code} className="text-tone-attention-fg">Check: {w.message}</p>)}
            </div>
          ) : null}
          {error ? <p id={ids.error} role="alert" className="text-sm text-tone-critical-fg">{error}</p> : null}
          <DialogFooter className="flex-wrap gap-2">
            {name ? (
              <Link
                href={relabelsHref({ mba: mba || name.suggestion.mba, line: lineId.trim() || null, channel: name.channel, entity: name.platformEntityId })}
                className="mr-auto self-center text-sm underline underline-offset-2"
              >
                More options (date range)
              </Link>
            ) : null}
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            {shown && !blocked && !same ? (
              <Button type="submit" variant="action" disabled={busy}>{shown.warnings.length ? "Link anyway" : "Link"}</Button>
            ) : (
              <Button type="submit" variant="action" disabled={busy}>Check</Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
