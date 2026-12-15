import type { KpiTileProps } from "./KpiTile"

export interface KpiBandProps {
  tiles: KpiTileProps[]
  /** Optional title, e.g. "Delivery KPIs" or "Efficiency metrics". */
  title?: string
  /** Optional subtitle. */
  subtitle?: string
  className?: string
}

/** "0.00%" and the like: a figure that reads as zero. */
function readsZero(value: string): boolean {
  const n = Number(value.replace(/[^0-9.-]/g, ""))
  return value.trim() !== "" && Number.isFinite(n) && n === 0
}

/**
 * Q488: tiles with nothing to show stay off the page. A tile with no value
 * (not tracked, none recorded) and a conversion rate with no conversions.
 */
export function visibleKpiTiles(tiles: readonly KpiTileProps[]): KpiTileProps[] {
  return tiles.filter((tile) => {
    if (tile.value == null) return false
    if (/^(CVR|conversion rate)$/i.test(tile.label) && readsZero(tile.value)) return false
    return true
  })
}
