"use client"

import { ChevronRight, Download } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { RENAME_HOW_TO, type RenameItem, type RenameSource } from "@/lib/dataQuality/renameSheets"

const LEVEL: Record<RenameSource, string> = { google_ads: "ad group", meta: "ad set", cm360: "placement", dv360: "line item" }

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
  const notFound = items?.filter((i) => i.byHand) ?? []
  // Each import runs in one account (CM360: one campaign), so one file each.
  const groups = [...new Map(ready.flatMap((i) => i.targets).map((t) => [t.group ?? "", t.groupName ?? t.group ?? "Unknown account"])).entries()]
  const href = (group: string) => `/api/data-quality/rename-sheet?source=${source}${group ? `&group=${encodeURIComponent(group)}` : ""}`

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
            {groups.map(([id, label]) => (
              <Button key={id} asChild variant="outline" className="min-h-10">
                <a href={href(id)} download>
                  <Download aria-hidden className="h-4 w-4" />
                  Rename sheet for {label}
                </a>
              </Button>
            ))}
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
          Rename {notFound.length === 1 ? "this linked name" : `these ${notFound.length} linked names`} by hand (not found in the platform tables Snowflake holds, or the new name would carry two line ids): {notFound.slice(0, 5).map((i) => `${i.name} (add ${i.lineItemId})`).join(", ")}
          {notFound.length > 5 ? ` and ${notFound.length - 5} more` : ""}.
        </p>
      ) : null}
    </section>
  )
}
