/**
 * Codex phase 2 (P2-1): delegated Microsoft sign-in for one person, on the
 * separate Entra app "AssembledView Codex M365" (CODEX_M365_CLIENT_ID and
 * CODEX_M365_CLIENT_SECRET, tenant M365_TENANT_ID). Authorization code with
 * PKCE; the server holds the client secret. Never shares names with the
 * app-only M365_* or PARTNER_INGEST_* apps (C-116).
 *
 * Pure apart from the injected GraphTransport, so tests never call
 * Microsoft. Nothing here logs: errors carry only Microsoft's error code and
 * the HTTP status, never a response body or a token.
 */
import { MS_GRAPH_BASE_URL, MS_LOGIN_BASE_URL } from "@/lib/config/endpoints"
import type { GraphTransport } from "@/lib/m365/graphTransport"

type Env = Record<string, string | undefined>

export type M365DelegatedConfig = { tenantId: string; clientId: string; clientSecret: string }

/** Asked at Connect: who the person is, and a refresh token. */
const M365_BASE_SCOPES = ["openid", "profile", "offline_access", "User.Read"] as const
/** Asked the first time a feature is used (incremental consent). */
/** search (Codex phase 4): Files.Read.All lets Microsoft search the SharePoint files the person can open. */
/** `mail_drafts` is AVA's Outlook drafts (R8): Mail.ReadWrite, never Mail.Send. */
export const M365_FEATURE_SCOPES = { mail: "Mail.ReadBasic", files: "Files.Read", mail_drafts: "Mail.ReadWrite", teams: "Chat.Read", calendar: "Calendars.Read", search: "Files.Read.All" } as const
export type M365Feature = keyof typeof M365_FEATURE_SCOPES

export function isM365Feature(value: unknown): value is M365Feature {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(M365_FEATURE_SCOPES, value)
}

/** Null until both CODEX_M365_* vars and M365_TENANT_ID are set. */
export function codexM365Config(env: Env = process.env as Env): M365DelegatedConfig | null {
  const tenantId = env.M365_TENANT_ID?.trim() ?? ""
  const clientId = env.CODEX_M365_CLIENT_ID?.trim() ?? ""
  const clientSecret = env.CODEX_M365_CLIENT_SECRET?.trim() ?? ""
  return tenantId && clientId && clientSecret ? { tenantId, clientId, clientSecret } : null
}

/** Base scopes, then the ones already granted, then the extra ones; no duplicates (case-insensitive). */
export function mergeScopes(...lists: ReadonlyArray<readonly string[]>): string[] {
  const seen = new Map<string, string>()
  for (const list of [M365_BASE_SCOPES, ...lists]) {
    for (const s of list) {
      const scope = s.trim()
      if (scope && !seen.has(scope.toLowerCase())) seen.set(scope.toLowerCase(), scope)
    }
  }
  return [...seen.values()]
}

/** True when every scope in `needed` is in `granted` (case-insensitive). */
export function hasScopes(granted: readonly string[], needed: readonly string[]): boolean {
  const have = new Set(granted.map((s) => s.toLowerCase()))
  return needed.every((s) => have.has(s.toLowerCase()))
}

/** The scopes Microsoft returned (space separated, sometimes with the Graph prefix). */
export function parseGrantedScopes(raw: unknown): string[] {
  if (typeof raw !== "string") return []
  return raw
    .split(/\s+/)
    .map((s) => s.replace(/^https:\/\/graph\.microsoft\.com\//i, "").trim())
    .filter(Boolean)
}

function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url")
}

/** A PKCE verifier (43 chars) and its S256 challenge, plus a random state. */
export async function newPkce(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))
  return { verifier, challenge: b64url(digest), state: b64url(crypto.getRandomValues(new Uint8Array(24))) }
}

function authBase(config: M365DelegatedConfig): string {
  return `${MS_LOGIN_BASE_URL}/${encodeURIComponent(config.tenantId)}/oauth2/v2.0`
}

export function authorizeUrl(input: {
  config: M365DelegatedConfig
  redirectUri: string
  scopes: readonly string[]
  state: string
  challenge: string
  loginHint?: string | null
}): string {
  const params = new URLSearchParams({
    client_id: input.config.clientId,
    response_type: "code",
    redirect_uri: input.redirectUri,
    response_mode: "query",
    scope: input.scopes.join(" "),
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: "S256",
  })
  if (input.loginHint) params.set("login_hint", input.loginHint)
  return `${authBase(input.config)}/authorize?${params.toString()}`
}

/** A Microsoft refusal. `code` is Microsoft's error code (or ours); there is no body. */
export class M365AuthError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(`Microsoft 365 request failed: ${code} (${status})`)
    this.name = "M365AuthError"
  }
}

export type M365TokenSet = { accessToken: string; refreshToken: string | null; expiresInSec: number; scopes: string[] }

function errorCode(bodyText: string): string {
  try {
    const j = JSON.parse(bodyText) as { error?: unknown }
    if (typeof j.error === "string" && /^[a-z_]{1,64}$/i.test(j.error)) return j.error
    const inner = (j.error as { code?: unknown } | undefined)?.code
    if (typeof inner === "string" && /^[A-Za-z_]{1,64}$/.test(inner)) return inner
  } catch {
    // not JSON
  }
  return "unknown_error"
}

async function tokenRequest(config: M365DelegatedConfig, transport: GraphTransport, form: Record<string, string>): Promise<M365TokenSet> {
  const res = await transport({
    method: "POST",
    url: `${authBase(config)}/token`,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...form }).toString(),
  })
  if (res.status < 200 || res.status >= 300) throw new M365AuthError(errorCode(res.bodyText), res.status)
  let json: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown }
  try {
    json = JSON.parse(res.bodyText)
  } catch {
    throw new M365AuthError("bad_token_response", res.status)
  }
  if (typeof json.access_token !== "string" || !json.access_token) throw new M365AuthError("bad_token_response", res.status)
  return {
    accessToken: json.access_token,
    refreshToken: typeof json.refresh_token === "string" && json.refresh_token ? json.refresh_token : null,
    expiresInSec: Number(json.expires_in) > 0 ? Number(json.expires_in) : 3600,
    scopes: parseGrantedScopes(json.scope),
  }
}

export function exchangeCode(input: {
  config: M365DelegatedConfig
  transport: GraphTransport
  code: string
  verifier: string
  redirectUri: string
  scopes: readonly string[]
}): Promise<M365TokenSet> {
  return tokenRequest(input.config, input.transport, {
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier,
    scope: input.scopes.join(" "),
  })
}

export function refreshAccessToken(input: {
  config: M365DelegatedConfig
  transport: GraphTransport
  refreshToken: string
  scopes: readonly string[]
}): Promise<M365TokenSet> {
  return tokenRequest(input.config, input.transport, {
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    scope: input.scopes.join(" "),
  })
}

export type M365Me = { id: string; mail: string | null; userPrincipalName: string | null }

/** GET /me (User.Read): the signed-in account, to match against the session. */
export async function readMe(transport: GraphTransport, accessToken: string): Promise<M365Me> {
  const res = await transport({
    method: "GET",
    url: `${MS_GRAPH_BASE_URL}/me?$select=id,mail,userPrincipalName`,
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (res.status < 200 || res.status >= 300) throw new M365AuthError(errorCode(res.bodyText), res.status)
  const j = JSON.parse(res.bodyText) as { id?: unknown; mail?: unknown; userPrincipalName?: unknown }
  if (typeof j.id !== "string" || !j.id) throw new M365AuthError("bad_me_response", res.status)
  return {
    id: j.id,
    mail: typeof j.mail === "string" && j.mail ? j.mail : null,
    userPrincipalName: typeof j.userPrincipalName === "string" && j.userPrincipalName ? j.userPrincipalName : null,
  }
}

/**
 * The Microsoft account is the session's person when its mail or UPN equals
 * the session email or one of that person's roster aliases. Returns the
 * matching address (lower case), or null to refuse.
 */
export function matchingAccount(me: M365Me, sessionEmail: string, aliases: readonly string[]): string | null {
  const allowed = new Set([sessionEmail, ...aliases].map((e) => e.trim().toLowerCase()).filter(Boolean))
  for (const candidate of [me.mail, me.userPrincipalName]) {
    const c = candidate?.trim().toLowerCase()
    if (c && allowed.has(c)) return c
  }
  return null
}
