/**
 * Wall screen device link rows and their state (wall screen D6). Pure.
 */
export type ScreenLinkRow = {
  id: number
  label: string
  createdAt: string
  createdBy: string
  expiresAt: string | null
  revokedAt: string | null
  revokedBy: string | null
  lastSeenAt: string | null
}

export type ScreenLinkState = "active" | "expired" | "revoked"

export function screenLinkState(link: Pick<ScreenLinkRow, "expiresAt" | "revokedAt">, now: Date = new Date()): ScreenLinkState {
  if (link.revokedAt) return "revoked"
  if (link.expiresAt && Date.parse(link.expiresAt) <= now.getTime()) return "expired"
  return "active"
}
