import type { UnmappedDeliveryRow } from "@/lib/pacing/admin/unmappedDelivery"
import { mbaStem } from "@/lib/pacing/relabel/shared/relabelPageUrl"

export type NameGroup = { label: string; names: UnmappedDeliveryRow[]; impressions: number; spend: number }

export const NO_CLIENT = "No client found"

/**
 * Sources page: unmatched names grouped by client (Luke 15 Dec). The client
 * comes from the suggested plan or stem; else the plan's letter stem, else the
 * search account's name (its id when the name is unknown), else "No client found" (always last). A–Z otherwise.
 */
export function groupNames(
  names: readonly UnmappedDeliveryRow[],
  clientNames: Readonly<Record<string, string>>,
  accountNames: Readonly<Record<string, string>> = {},
): NameGroup[] {
  const groups = new Map<string, NameGroup>()
  for (const n of names) {
    const mba = n.suggestion.mba?.trim()
    const label = (mba && (clientNames[mba.toLowerCase()] ?? mbaStem(mba))) || (n.account ? accountNames[n.account] ?? `Account ${n.account}` : NO_CLIENT)
    const g = groups.get(label) ?? { label, names: [], impressions: 0, spend: 0 }
    g.names.push(n)
    g.impressions += n.impressions
    g.spend += n.spend ?? 0
    groups.set(label, g)
  }
  return [...groups.values()].sort((a, b) => Number(a.label === NO_CLIENT) - Number(b.label === NO_CLIENT) || a.label.localeCompare(b.label))
}
