"use client"

import { ChevronRight, Download } from "lucide-react"
import { useEffect, useState } from "react"

import { ErrorState, LoadingState } from "@/components/ui/states"
import { RENAME_HOW_TO, type RenameItem, type RenameSource } from "@/lib/dataQuality/renameSheets"

const LEVEL: Record<RenameSource, string> = { google_ads: "ad group", meta: "ad set", cm360: "placement", dv360: "line item" }
const LINK = "inline-flex min-h-10 items-center gap-2 rounded-input border border-border px-3 text-sm font-medium hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

/**
 * Phase 4 (Q471-479): names linked to a plan line by a relabel whose platform
 * name lacks the line id, with the file to import into the platform. Once
 * renamed, pacing reads the id from the name. Download only.
 */
export function RenameSheetSection({ source, reloadKey }: { source: RenameSource; reloadKey: number }) {
  const [items, setItems] = useState<RenameItem[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let live = true
    setItems(null)
    setError(false)
    fetch(`/api/data-quality/rename-sheet?source=${source}&format=json`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { items: RenameItem[] }) => live && setItems(j.items))
      .catch(() => live && setError(true))
    return () => {
      live = false
    }
  }, [source, reloadKey])

  const level = LEVEL[source]
  const ready = items?.filter((i) => i.targets.length) ?? []
  const notFound = items?.filter((i) => !i.targets.length) ?? []
  const href = (campaign?: string) => `/api/data-quality/rename-sheet?source=${source}${campaign ? `&campaign=${encodeURIComponent(campaign)}` : ""}`
  // CM360 imports one campaign at a time.
  const campaigns = source === "cm360"
    ? [...new Map(ready.flatMap((i) => i.targets).map((t) => [t.campaignId ?? "", t.campaignName ?? t.campaignId ?? "No campaign"])).entries()]
    : []

  return (
    <section aria-labelledby={`dq-rename-${source}`} className="space-y-2 rounded-input border border-border p-3">
      <h3 id={`dq-rename-${source}`} className="text-sm font-semibold">Rename sheet</h3>
      {error ? <ErrorState title="Couldn't read the names to rename" /> : null}
      {!items && !error ? <LoadingState rows={2} aria-label="Reading linked names" /> : null}
      {items && ready.length === 0 && notFound.length === 0 ? (
        <p className="text-sm text-muted-foreground">Every linked {level} already ends with its plan line id.</p>
      ) : null}
      {ready.length ? (
        <>
          <p className="text-sm">
            {ready.length} linked {level}{ready.length === 1 ? "" : "s"} don&apos;t end with their plan line id. Import the sheet so the name carries it and pacing matches it without a relabel.
          </p>
          <div className="flex flex-wrap gap-2">
            {campaigns.length > 1 ? (
              campaigns.map(([id, label]) => (
                <a key={id} href={href(id)} download className={LINK}>
                  <Download aria-hidden className="h-4 w-4" />
                  Download for {label}
                </a>
              ))
            ) : (
              <a href={href()} download className={LINK}>
                <Download aria-hidden className="h-4 w-4" />
                Download rename sheet
              </a>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{RENAME_HOW_TO[source]} Try one row first.</p>
          <details className="group">
            <summary className="flex min-h-10 cursor-pointer items-center gap-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ChevronRight aria-hidden className="h-4 w-4 transition-transform group-open:rotate-90" />
              See the new names
            </summary>
            <ul className="divide-y divide-border">
              {ready.flatMap((i) => i.targets.map((t) => (
                <li key={`${i.platformEntityId}|${t.id}`} className="py-2 text-sm">
                  <p className="break-all font-mono text-muted-foreground"><span className="sr-only">From </span>{t.name}</p>
                  <p className="break-all font-mono"><span aria-hidden>→ </span><span className="sr-only">to </span>{t.newName}</p>
                </li>
              )))}
            </ul>
          </details>
        </>
      ) : null}
      {notFound.length ? (
        <p className="text-sm text-muted-foreground">
          {notFound.length} linked name{notFound.length === 1 ? "" : "s"} couldn&apos;t be found in the platform tables Snowflake holds, so rename {notFound.length === 1 ? "it" : "them"} by hand: {notFound.slice(0, 5).map((i) => `${i.name} (add ${i.lineItemId})`).join(", ")}
          {notFound.length > 5 ? ` and ${notFound.length - 5} more` : ""}.
        </p>
      ) : null}
    </section>
  )
}
