"use client"

import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { IngestReviewPackage } from "@/lib/mediaplans/ingest/buildIngestReview"
import { formatMoney } from "@/lib/format/money"

/**
 * Q759/Q758: a publisher file with more than one campaign tab. The planner
 * picks the one tab for this plan; bonus tabs are listed so they can be
 * loaded into the same plan afterwards (their lines are bonus buy type).
 */
export function IngestTabPicker({
  review,
  stageId,
  onPicked,
}: {
  review: IngestReviewPackage
  stageId: string
  onPicked: (review: IngestReviewPackage) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const tabs = review.campaign_tabs ?? []
  if (tabs.length < 2 || !stageId) return null
  const current = review.picked_sheet_name ?? (review.needs_tab_choice ? null : review.sheet_name)

  async function pick(sheetName: string) {
    setBusy(sheetName)
    setError(null)
    try {
      const res = await fetch("/api/admin/ingest/pick-tab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stageId, sheetName }),
      })
      const json = (await res.json()) as { review?: IngestReviewPackage; error?: string }
      if (!res.ok || !json.review) throw new Error(json.error || `HTTP ${res.status}`)
      onPicked(json.review)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that tab")
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="space-y-3 rounded-card border border-border bg-card p-4 shadow-e1">
      <h2 className="text-sm font-semibold text-foreground">
        {review.needs_tab_choice ? "Pick the tab for this plan" : "Campaign tabs in this file"}
      </h2>
      <p className="text-xs text-muted-foreground">
        Each tab is read on its own. Bonus tabs can be loaded into the same plan after the paid tab.
      </p>
      {error ? <p className="text-sm text-status-critical-fg">{error}</p> : null}
      <ul className="divide-y divide-border">
        {tabs.map((t) => (
          <li key={t.sheet_name} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span className="flex items-center gap-2">
              <span className="font-medium text-foreground">{t.sheet_name}</span>
              {t.bonus ? <Badge variant="secondary">Bonus</Badge> : null}
              <span className="text-muted-foreground">
                {t.line_count} lines · {formatMoney(t.total_media_amount)}
              </span>
            </span>
            {t.sheet_name === current ? (
              <Badge variant="outline">Reading this tab</Badge>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void pick(t.sheet_name)}
              >
                {busy === t.sheet_name ? "Reading…" : "Use this tab"}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
