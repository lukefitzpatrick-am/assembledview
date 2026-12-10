/**
 * Wall screen device link tokens (wall screen D6). A token is
 * "<id>.<base64url HMAC-SHA256(key, 'screen-link.' + id)>" with the key for
 * SigningPurpose "wall-screen". Nothing secret is stored: the row id is in
 * screen_links, and revoking the row (or rotating APP_SIGNING_SECRET) ends
 * the link. Node only (node:crypto).
 */
import { createHmac, timingSafeEqual } from "node:crypto"

const MAX_TOKEN_LENGTH = 120
const TOKEN_SHAPE = /^([1-9][0-9]{0,15})\.([A-Za-z0-9_-]{43})$/

function mac(id: number, key: string): string {
  return createHmac("sha256", key).update(`screen-link.${id}`).digest("base64url")
}

export function screenLinkToken(id: number, key: string): string {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("screen link id must be a positive integer")
  return `${id}.${mac(id, key)}`
}

/** The link id when the token is well formed and its MAC matches, else null. */
export function verifyScreenLinkToken(token: unknown, key: string | null): number | null {
  if (!key || typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) return null
  const m = TOKEN_SHAPE.exec(token)
  if (!m) return null
  const id = Number(m[1])
  if (!Number.isSafeInteger(id)) return null
  const expected = Buffer.from(mac(id, key))
  const given = Buffer.from(m[2]!)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  return id
}
