/**
 * Confirm before writes (security L10). A preview tool signs a token for what
 * it showed; the token leaves on the turn's side channel (never model-facing)
 * and the widget sends it back with the person's next message only. An apply
 * runs only with a token from the request (so from an earlier run) that
 * verifies for this person, this kind and this exact thing (the staged
 * schedule, or the very ops shown), and is under an hour old.
 *
 * token = "pv1." base64url(payload JSON) "." base64url(HMAC-SHA256(key, payload)), key purpose "ava-preview".
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto"

import { signingKeyForSync } from "@/lib/security/signingSecretNode"

import type { AvaToolContext } from "./types"

/** "ingest": the staged schedule review. "lines": an adjust_line_items diff. */
export type AvaPreviewKind = "ingest" | "lines"
export const AVA_PREVIEW_KINDS: readonly AvaPreviewKind[] = ["ingest", "lines"]

const PREFIX = "pv1"
export const PREVIEW_TTL_MS = 60 * 60 * 1000
export const MAX_PREVIEW_TOKEN_LENGTH = 2_000

type Payload = { k: AvaPreviewKind; sub: string; ref: string; iat: number; n: string }

const mac = (body: string, key: string) => createHmac("sha256", key).update(`${PREFIX}.${body}`).digest("base64url")

/** Stable hash of the thing previewed (key order does not matter). */
export function previewRef(value: unknown): string {
  const stable = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)])) : v
  return createHash("sha256").update(JSON.stringify(stable(value))).digest("base64url")
}

/** Signs a token for this preview onto the side channel. No key or no user: no token, so no apply later (fail closed). */
export function issuePreview(context: AvaToolContext, kind: AvaPreviewKind, ref: string, now = new Date()): void {
  const key = signingKeyForSync("ava-preview")
  if (!key || !context.userSub) return
  const payload: Payload = { k: kind, sub: context.userSub, ref, iat: now.getTime(), n: randomUUID() }
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  ;(context.capturedPreviewTokens ??= {})[kind] = `${PREFIX}.${body}.${mac(body, key)}`
}

/** The refusal when the request carries no valid earlier preview of exactly this, else null. */
export function previewRefusal(context: AvaToolContext, kind: AvaPreviewKind, ref: string, now = new Date()): string | null {
  const refuse = "Refused: the person hasn't seen a preview of exactly this before their latest message. Show the preview, stop, and apply only after they say yes in their next message."
  const token = context.previewTokens?.[kind]
  const key = signingKeyForSync("ava-preview")
  if (!key || !context.userSub || typeof token !== "string" || token.length > MAX_PREVIEW_TOKEN_LENGTH) return refuse
  const [prefix, body, given] = token.split(".")
  if (prefix !== PREFIX || !body || !given) return refuse
  const expected = Buffer.from(mac(body, key))
  if (expected.length !== Buffer.byteLength(given) || !timingSafeEqual(expected, Buffer.from(given))) return refuse
  let p: Payload
  try {
    p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload
  } catch {
    return refuse
  }
  if (p?.k !== kind || p.sub !== context.userSub || p.ref !== ref || typeof p.iat !== "number") return refuse
  if (now.getTime() - p.iat > PREVIEW_TTL_MS || p.iat > now.getTime() + 60_000) return refuse
  return null
}
