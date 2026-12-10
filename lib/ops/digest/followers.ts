/**
 * Q320 (switch pacing_digest_to_followers): the pacing digest cut down to the
 * campaigns each person follows. Pure. One digest per follower with at least
 * one followed campaign in the digest; the ops-only sections (relabels, data
 * checks, unmatched delivery, data quality) are left out. The ops email is
 * built from the full payload, unchanged.
 */
import { groupDigestByBand } from "./banding"
import type { PacingDigestPayload } from "./buildPacingDigest"

export type FollowRow = { email: string; mbaNumber: string }

/** The payload's rows for the given MBA numbers (any letter case), with groups and counts rebuilt. */
export function digestForMbas(payload: PacingDigestPayload, mbas: Iterable<string>): PacingDigestPayload {
  const want = new Set([...mbas].map((m) => m.trim().toLowerCase()))
  const rows = payload.rows.filter((r) => want.has(r.mbaNumber.trim().toLowerCase()))
  const groups = groupDigestByBand(rows)
  return {
    asOfDate: payload.asOfDate,
    countToDate: payload.countToDate,
    builtAt: payload.builtAt,
    cacheNote: payload.cacheNote,
    rows,
    atRisk: groups["at-risk"],
    groups,
    counts: {
      atRisk: groups["at-risk"].length,
      behind: groups.behind.length,
      on: groups.on.length,
      ahead: groups.ahead.length,
      noData: groups["no-data"].length,
      total: rows.length,
    },
  }
}

/** One cut-down digest per follower, emails sorted; followers with nothing in the digest are left out. */
export function followerDigests(payload: PacingDigestPayload, follows: readonly FollowRow[]): { email: string; payload: PacingDigestPayload }[] {
  const byEmail = new Map<string, string[]>()
  for (const f of follows) {
    const email = f.email.trim().toLowerCase()
    if (!email) continue
    byEmail.set(email, [...(byEmail.get(email) ?? []), f.mbaNumber])
  }
  return [...byEmail.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([email, mbas]) => ({ email, payload: digestForMbas(payload, mbas) }))
    .filter((d) => d.payload.rows.length > 0)
}

export function followerDigestSubject(payload: PacingDigestPayload): string {
  const { atRisk, total } = payload.counts
  return `Pacing for the campaigns you follow: ${atRisk} at risk of ${total}`
}
