/**
 * Codex phase 2 (P2-2): the one place a Microsoft Graph access token for a
 * person is made. `getGraphAccessToken(request, scopes)` reads the Auth0
 * session itself: there is no email argument, so no caller can ask for
 * someone else's token (a test pins the signature). AVA's later use of mail
 * and files goes through here too.
 *
 * Access tokens live only in this instance's memory, until 60 seconds before
 * they expire. They are never written to the database or a log. A rotated
 * refresh token is sealed again and stored. Errors log only Microsoft's
 * error code.
 */
import "server-only"

import type { NextRequest } from "next/server"

import { auth0 } from "@/lib/auth0"
import { normaliseEmail } from "@/lib/email/address"
import { codexM365Config, hasScopes, M365AuthError, mergeScopes, refreshAccessToken, type M365DelegatedConfig } from "@/lib/m365/delegatedAuth"
import { createFetchGraphTransport, type GraphTransport } from "@/lib/m365/graphTransport"
import { openToken, sealToken } from "@/lib/m365/tokenCrypto"
import { readM365Connection, touchM365Connection, type M365Connection } from "@/lib/codex/m365Repo"

export const ACCESS_TOKEN_SKEW_MS = 60_000

export type GraphTokenResult =
  | { ok: true; accessToken: string; ownerEmail: string; account: string }
  | {
      ok: false
      /** not_signed_in: no session. not_configured: the Entra app env vars are missing.
       * not_connected: no row. consent_needed: a scope not granted yet (Connect again with the feature).
       * reconnect: the stored token can't be opened or Microsoft refused it. */
      reason: "not_signed_in" | "not_configured" | "not_connected" | "consent_needed" | "reconnect"
    }

export type M365TokenDeps = {
  sessionEmail: (request: Request) => Promise<string | null>
  config: () => M365DelegatedConfig | null
  transport: GraphTransport
  read: (ownerEmail: string) => Promise<M365Connection | null>
  touch: typeof touchM365Connection
  now: () => number
  logCode: (code: string) => void
}

type Cached = { accessToken: string; expiresAtMs: number }

/** The token service over `deps`. The live one is `getGraphAccessToken` below. */
export function createGraphTokenService(deps: M365TokenDeps) {
  const cache = new Map<string, Cached>()
  const keyFor = (owner: string, scopes: readonly string[]) =>
    `${owner}\n${[...scopes].map((s) => s.toLowerCase()).sort().join(" ")}`

  async function getGraphAccessToken(request: Request, scopes: readonly string[]): Promise<GraphTokenResult> {
    const email = normaliseEmail(await deps.sessionEmail(request))
    if (!email) return { ok: false, reason: "not_signed_in" }
    const config = deps.config()
    if (!config) return { ok: false, reason: "not_configured" }
    const conn = await deps.read(email)
    if (!conn) return { ok: false, reason: "not_connected" }
    if (!hasScopes(conn.scopes, scopes)) return { ok: false, reason: "consent_needed" }

    const key = keyFor(email, scopes)
    const hit = cache.get(key)
    if (hit && hit.expiresAtMs - ACCESS_TOKEN_SKEW_MS > deps.now()) {
      return { ok: true, accessToken: hit.accessToken, ownerEmail: email, account: conn.msAccount }
    }

    const refreshToken = await openToken(conn.sealed, email)
    if (!refreshToken) return { ok: false, reason: "reconnect" }
    try {
      const set = await refreshAccessToken({ config, transport: deps.transport, refreshToken, scopes: mergeScopes(scopes) })
      cache.set(key, { accessToken: set.accessToken, expiresAtMs: deps.now() + set.expiresInSec * 1000 })
      const sealed = set.refreshToken && set.refreshToken !== refreshToken ? await sealToken(set.refreshToken, email) : null
      await deps.touch(email, { sealed, scopes: set.scopes.length ? mergeScopes(conn.scopes, set.scopes) : null })
      return { ok: true, accessToken: set.accessToken, ownerEmail: email, account: conn.msAccount }
    } catch (error) {
      if (error instanceof M365AuthError) {
        deps.logCode(error.code)
        return { ok: false, reason: "reconnect" }
      }
      throw error
    }
  }

  /** Disconnect forgets this instance's access tokens for the person at once. */
  function forget(ownerEmail: string): void {
    const prefix = `${normaliseEmail(ownerEmail)}\n`
    for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key)
  }

  return { getGraphAccessToken, forget }
}

const live = createGraphTokenService({
  sessionEmail: async (request) => {
    const session = await auth0.getSession(request as NextRequest)
    const email = session?.user?.email
    return typeof email === "string" ? email : null
  },
  config: () => codexM365Config(),
  transport: createFetchGraphTransport(),
  read: (ownerEmail) => readM365Connection(ownerEmail),
  touch: (ownerEmail, update) => touchM365Connection(ownerEmail, update),
  now: () => Date.now(),
  logCode: (code) => console.warn(`Codex M365 token refresh refused: ${code}`),
})

/**
 * A Graph access token for the signed-in person, with `scopes` granted.
 * Takes the request, never an email: the session decides whose token it is.
 */
export function getGraphAccessToken(request: Request, scopes: readonly string[]): Promise<GraphTokenResult> {
  return live.getGraphAccessToken(request, scopes)
}

export function forgetGraphAccessTokens(ownerEmail: string): void {
  live.forget(ownerEmail)
}
