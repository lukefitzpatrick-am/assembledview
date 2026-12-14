import Link from "next/link"

import { formatDateShort } from "@/lib/format/date"
import type { RozHeatCell, RozSiteRow } from "@/lib/siteWatch/store"

/** Worst severity of a square: colour plus a mark, so it never relies on colour alone. */
const CELL: Record<string, { cls: string; mark: string; word: string }> = {
  critical: { cls: "bg-tone-critical text-background font-bold", mark: "!", word: "Critical" },
  high: { cls: "bg-tone-attention text-am-ink font-bold", mark: "▲", word: "High" },
  medium: { cls: "bg-tone-insight", mark: "", word: "Medium" },
  low: { cls: "bg-tone-neutral-bg", mark: "", word: "Low" },
}

/**
 * Roz heat map (Q412, B half): tracked sites down the side, scan dates
 * across, each square the worst change that day. A square links to that
 * site's changes on that day. Days are Melbourne scan dates, oldest first.
 */
export function RozHeatMap({ sites, cells, days, hrefFor }: {
  sites: RozSiteRow[]
  cells: RozHeatCell[]
  days: string[]
  hrefFor: (siteId: number, day: string) => string
}) {
  const at = new Map(cells.map((c) => [`${c.siteId}|${c.day}`, c]))
  const rows = sites.filter((s) => s.enabled || cells.some((c) => c.siteId === s.id))
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-xs">
        <caption className="sr-only">Worst change per site per day</caption>
        <thead>
          <tr>
            <th scope="col" className="text-left font-medium text-muted-foreground">Site</th>
            {days.map((d, i) => (
              <th key={d} scope="col" className="w-6 text-center font-normal text-muted-foreground">
                {i === days.length - 1 || d.endsWith("-01") ? formatDateShort(d) : Number(d.slice(8))}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <th scope="row" className="max-w-[12rem] truncate pr-2 text-left font-normal">{s.clientName ?? s.label}</th>
              {days.map((d) => {
                const c = at.get(`${s.id}|${d}`)
                if (!c) return <td key={d} className="h-6 rounded-sm bg-muted" aria-label={`${s.label}, ${formatDateShort(d)}: no changes`} />
                const look = CELL[c.worst] ?? CELL.low!
                return (
                  <td key={d} className={`h-6 rounded-sm p-0 text-center ${look.cls}`}>
                    <Link
                      href={hrefFor(s.id, d)}
                      className="block h-full w-full leading-6"
                      aria-label={`${s.label}, ${formatDateShort(d)}: worst ${look.word}, ${c.changes} change${c.changes === 1 ? "" : "s"}`}
                    >
                      {look.mark}
                    </Link>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted-foreground">
        Grey: no changes. Light: low. Blue: medium. Amber with ▲: high. Red with !: critical. Click a square for that day.
      </p>
    </div>
  )
}
