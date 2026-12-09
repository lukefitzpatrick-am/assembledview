import { resolveScopeStage, SCOPE_STAGES, type ScopeStage } from "@/lib/scopes/scopeStage"

/** The stages, in order. Old statuses (Approved, In-Progress, Submitted) group under their stage. */
export const KNOWN_SCOPE_STATUSES = SCOPE_STAGES

export type KnownScopeStatus = ScopeStage

export const OTHER_SCOPE_STATUS_GROUP = "Other / unrecognised"

export type ScopeStatusGroupable = {
  id: number
  project_status?: string | null
}

export type ScopeStatusGroup<T extends ScopeStatusGroupable> = {
  status: string
  scopes: T[]
  isKnown: boolean
}

/** Map a stored status to its stage, or null if unrecognised. */
export const resolveKnownScopeStatus = resolveScopeStage

/**
 * Group scopes for the workspace list. Known statuses keep their canonical
 * labels; everything else lands in "Other / unrecognised" — never dropped.
 */
export function groupScopesByStatus<T extends ScopeStatusGroupable>(
  scopes: T[],
): ScopeStatusGroup<T>[] {
  const knownBuckets = new Map<KnownScopeStatus, T[]>(
    KNOWN_SCOPE_STATUSES.map((s) => [s, []]),
  )
  const other: T[] = []

  for (const scope of scopes) {
    const known = resolveKnownScopeStatus(scope.project_status)
    if (known) knownBuckets.get(known)!.push(scope)
    else other.push(scope)
  }

  const groups: ScopeStatusGroup<T>[] = KNOWN_SCOPE_STATUSES.map((status) => ({
    status,
    scopes: knownBuckets.get(status)!,
    isKnown: true,
  }))

  if (other.length > 0) {
    groups.push({
      status: OTHER_SCOPE_STATUS_GROUP,
      scopes: other,
      isKnown: false,
    })
  }

  return groups
}
