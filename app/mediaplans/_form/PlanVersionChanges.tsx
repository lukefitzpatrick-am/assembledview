"use client"

import { useCallback, useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { SlideOver } from "@/components/ui/SlideOver"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import type { FieldChange, LineChange, PlanVersionStamp, VersionChanges } from "@/lib/mediaplan/versionChanges"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

export type PlanVersionChangesBody = {
  version: PlanVersionStamp
  previous: PlanVersionStamp | null
  versionNumbers: number[]
  changes: VersionChanges | null
}

const WHEN = new Intl.DateTimeFormat("en-AU", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: BUSINESS_TZ,
})

function when(value: string | null): string {
  if (!value) return "an unknown time"
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? "an unknown time" : WHEN.format(d)
}

/** Who saved the version and when. Unpublished saves record no person. */
export function versionStampLine(v: PlanVersionStamp): string {
  if (v.publishedAt) {
    const by = v.publishedBy && !v.publishedBy.startsWith("backfill:") ? v.publishedBy : "someone not recorded"
    return `Published by ${by} on ${when(v.publishedAt)}`
  }
  return `Saved on ${when(v.createdAt)}, not published (no name is recorded for unpublished saves)`
}

/** The version before and after `current` in the saved list. */
export function neighbourVersions(versionNumbers: number[], current: number) {
  const at = versionNumbers.indexOf(current)
  return {
    previous: at > 0 ? versionNumbers[at - 1]! : null,
    next: at >= 0 && at < versionNumbers.length - 1 ? versionNumbers[at + 1]! : null,
  }
}

function FieldList({ fields }: { fields: FieldChange[] }) {
  return (
    <ul className="mt-1 space-y-0.5 text-sm">
      {fields.map((f) => (
        <li key={f.field}>
          <span className="text-muted-foreground">{f.label}:</span> {f.before} <span aria-hidden>→</span>
          <span className="sr-only">changed to</span> {f.after}
        </li>
      ))}
    </ul>
  )
}

const LINE_KIND_LABEL: Record<LineChange["kind"], string> = {
  added: "Added",
  removed: "Removed",
  changed: "Changed",
}

function LineList({ lines }: { lines: LineChange[] }) {
  return (
    <ul className="space-y-3">
      {lines.map((line) => (
        <li key={`${line.kind}-${line.lineItemId}`} className="rounded-card border border-border px-4 py-3">
          <p className="text-sm font-semibold text-foreground">
            {LINE_KIND_LABEL[line.kind]} <span className="font-mono">{line.lineItemId}</span>
          </p>
          <p className="text-xs text-muted-foreground">{line.summary}</p>
          {line.kind === "changed" ? <FieldList fields={line.fields} /> : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * Read-only "Changes" panel (edit page, staff only): step through the plan's
 * saved versions and see what each changed since the one before. Saved
 * versions only, never unsaved typing; it never changes the form.
 */
export function PlanVersionChanges(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mbaNumber: string
  /** The version the page has loaded; the panel opens on it. */
  startVersion: number | null
}) {
  const { open, onOpenChange, mbaNumber, startVersion } = props
  const [version, setVersion] = useState<number | null>(startVersion)
  const [body, setBody] = useState<PlanVersionChangesBody | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // Reset while closed, so opening fetches the loaded version straight away.
  useEffect(() => {
    if (!open) setVersion(startVersion)
  }, [open, startVersion])

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true)
      setError(null)
      try {
        const qs = version != null ? `?version=${version}` : ""
        const res = await fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/changes${qs}`, {
          cache: "no-store",
          signal,
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : "Could not load the changes")
        setBody(data as PlanVersionChangesBody)
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") return
        setBody(null)
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [mbaNumber, version],
  )

  const inflight = useRef<AbortController | null>(null)
  const run = useCallback(() => {
    inflight.current?.abort()
    const controller = new AbortController()
    inflight.current = controller
    void load(controller.signal)
  }, [load])

  useEffect(() => {
    if (!open || !mbaNumber) return
    run()
    return () => inflight.current?.abort()
  }, [open, mbaNumber, run])

  const shown = body?.version.versionNumber ?? version
  const steps = body && shown != null ? neighbourVersions(body.versionNumbers, shown) : { previous: null, next: null }

  return (
    <SlideOver
      open={open}
      onOpenChange={onOpenChange}
      title="Changes"
      description="What each saved version changed since the one before it. Unsaved changes are not shown."
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 px-6 py-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || steps.previous == null}
          onClick={() => setVersion(steps.previous)}
        >
          Previous version
        </Button>
        <p className="text-sm font-semibold" aria-live="polite">
          {shown != null ? `Version ${shown}` : "Newest version"}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || steps.next == null}
          onClick={() => setVersion(steps.next)}
        >
          Next version
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {loading ? (
          <LoadingState rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={run} />
        ) : body ? (
          <div className="space-y-5">
            <div className="text-sm">
              <p>{versionStampLine(body.version)}</p>
              <p className="text-muted-foreground">
                {body.previous ? `Compared with version ${body.previous.versionNumber}.` : "This is the first saved version, so there is nothing before it to compare."}
              </p>
            </div>
            {body.changes == null ? null : body.changes.same ? (
              <EmptyState
                title="No changes"
                message="Nothing changed in the plan details or the line items' publisher, buy type, flags, bursts, budget, rate or deliverables. Billing months, fees and other line settings are not compared."
              />
            ) : (
              <>
                {body.changes.plan.length > 0 ? (
                  <section>
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Plan</h3>
                    <FieldList fields={body.changes.plan} />
                  </section>
                ) : null}
                {body.changes.lines.length > 0 ? (
                  <section className="space-y-2">
                    <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                      Line items ({body.changes.lines.length})
                    </h3>
                    <LineList lines={body.changes.lines} />
                  </section>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>
    </SlideOver>
  )
}
