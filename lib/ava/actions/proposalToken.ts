/**
 * Signed AVA action proposals (R4). The app, never the model, builds the
 * proposal and signs it; the confirm route acts only on a token that
 * verifies, is for this person and has not expired.
 *
 * token = "p1." base64url(payload JSON) "." base64url(HMAC-SHA256(key, payload))
 * Key: APP_SIGNING_SECRET, purpose "ava-action". No key: no proposal is made.
 * The hash (sha256 of the payload) is the action log's unique key, so one
 * proposal applies once.
 */
import "server-only"

import { createHash, createHmac, timingSafeEqual } from "node:crypto"

import { signingKeyForSync } from "@/lib/security/signingSecretNode"

const PREFIX = "p1"
/** Room for a client brain (Q82: the card shows and signs the full text). */
const MAX_TOKEN_LENGTH = 200_000
/** The person's words kept with a proposal (signed, then logged). Short, so the token stays well under the cap. */
const MAX_ASK_LENGTH = 1_000
/** A proposal waits 30 minutes for its confirm. */
export const PROPOSAL_TTL_MS = 30 * 60 * 1000

export type AvaActionName = "codex_task_create" | "m365_mail_draft" | "client_brain_save"

type ProposalPayload<D> = { v: 1; action: AvaActionName; sub: string; email: string; ask: string | null; iat: number; exp: number; data: D }

function mac(body: string, key: string): string {
  return createHmac("sha256", key).update(`${PREFIX}.${body}`).digest("base64url")
}

export function signProposal<D>(
  input: { action: AvaActionName; sub: string; email: string; ask: string | null; data: D },
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): string | null {
  const key = signingKeyForSync("ava-action", env)
  if (!key) return null
  const payload: ProposalPayload<D> = { v: 1, ...input, ask: input.ask?.slice(0, MAX_ASK_LENGTH) ?? null, iat: now.getTime(), exp: now.getTime() + PROPOSAL_TTL_MS }
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  const token = `${PREFIX}.${body}.${mac(body, key)}`
  // A token verify would refuse is never handed out (a long brain in multi-byte text).
  return token.length > MAX_TOKEN_LENGTH ? null : token
}

export type VerifiedProposal<D> = { ok: true; payload: ProposalPayload<D>; hash: string } | { ok: false; reason: "invalid" | "expired" | "not_yours" }

export function verifyProposal<D>(
  token: unknown,
  who: { sub: string },
  env: Record<string, string | undefined> = process.env,
  now: Date = new Date(),
): VerifiedProposal<D> {
  const key = signingKeyForSync("ava-action", env)
  if (!key || typeof token !== "string" || token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: "invalid" }
  const parts = token.split(".")
  if (parts.length !== 3 || parts[0] !== PREFIX || !parts[1] || !parts[2]) return { ok: false, reason: "invalid" }
  const [, body, given] = parts as [string, string, string]
  const expected = Buffer.from(mac(body, key))
  const actual = Buffer.from(given)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: "invalid" }
  let payload: ProposalPayload<D>
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as ProposalPayload<D>
  } catch {
    return { ok: false, reason: "invalid" }
  }
  if (payload?.v !== 1 || typeof payload.sub !== "string" || typeof payload.exp !== "number") return { ok: false, reason: "invalid" }
  if (payload.sub !== who.sub) return { ok: false, reason: "not_yours" }
  if (now.getTime() > payload.exp) return { ok: false, reason: "expired" }
  return { ok: true, payload, hash: createHash("sha256").update(body).digest("hex") }
}
