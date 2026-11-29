/**
 * Codex phase 2 (P2-1): the sign-in round trip's state. The connect route
 * puts the state, the PKCE verifier and the scopes asked for in one httpOnly
 * cookie, sealed with the m365-token key and bound to the session email, so
 * the cookie can't be read, changed or replayed by another person. The
 * callback opens it with its own session email and checks the state and age.
 */
import { openToken, sealToken } from "@/lib/m365/tokenCrypto"

export const M365_OAUTH_COOKIE = "codex_m365_oauth"
/** The cookie and the round trip expire after 10 minutes. */
export const M365_OAUTH_MAX_AGE_SEC = 600

type Env = Record<string, string | undefined>

export type M365OAuthState = { state: string; verifier: string; scopes: string[]; iat: number }

const aad = (email: string) => `oauth:${email.trim().toLowerCase()}`

export async function sealOAuthState(value: M365OAuthState, sessionEmail: string, env?: Env): Promise<string> {
  const sealed = await sealToken(JSON.stringify(value), aad(sessionEmail), env)
  return `${sealed.keyVersion}.${sealed.iv}.${sealed.ciphertext}`
}

/** The state when the cookie opens for this session, matches `returnedState` and is fresh; else null. */
export async function openOAuthState(
  cookie: string | null | undefined,
  sessionEmail: string,
  returnedState: string | null,
  nowMs: number,
  env?: Env,
): Promise<M365OAuthState | null> {
  if (!cookie || !returnedState) return null
  const [v, iv, ciphertext] = cookie.split(".")
  if (!v || !iv || !ciphertext) return null
  const text = await openToken({ keyVersion: Number(v), iv, ciphertext }, aad(sessionEmail), env)
  if (!text) return null
  let parsed: M365OAuthState
  try {
    parsed = JSON.parse(text) as M365OAuthState
  } catch {
    return null
  }
  if (typeof parsed.state !== "string" || typeof parsed.verifier !== "string" || !Array.isArray(parsed.scopes)) return null
  if (parsed.state !== returnedState) return null
  if (!(nowMs - parsed.iat >= 0 && nowMs - parsed.iat <= M365_OAUTH_MAX_AGE_SEC * 1000)) return null
  return parsed
}
