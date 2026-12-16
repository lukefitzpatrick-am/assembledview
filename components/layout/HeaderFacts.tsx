import type { ReactNode } from "react"

/**
 * Header facts card (Q715 option 3): one row per system, each with its own
 * fix-it link, on the right of the client and publisher page headers.
 */
export function HeaderFacts({ label, rows }: { label: string; rows: { label: string; value: ReactNode }[] }) {
  const shown = rows.filter((r) => r.value != null && r.value !== false)
  if (shown.length === 0) return null
  return (
    <dl aria-label={label} className="w-full min-w-[18rem] max-w-sm rounded-card border border-border bg-card px-4 py-2 text-sm sm:w-auto">
      {shown.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-4 border-b border-border py-1.5 last:border-b-0">
          <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
          <dd className="flex min-w-0 flex-wrap items-center justify-end gap-2 text-right">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}
