/**
 * Codex phase 2 (P2-3 to P2-5): turns a pasted Microsoft 365 link into the
 * stored link, checking it against Microsoft first, and opens one.
 *
 * - m365_mail: the message must be in the session person's own mailbox
 *   (read with their Mail.ReadBasic token). Owner only: only they see its
 *   subject or can open it.
 * - m365_file: a client SharePoint file resolves app-only on the existing
 *   AssembledView app (Sites.Selected, granted `cli-*` sites only) and is
 *   shown to everyone who can see the task; a personal OneDrive file
 *   resolves with the owner's Files.Read and is owner only. Stored as drive
 *   and item id, so Open follows renames and moves.
 * - m365_message: a Teams message address, checked for shape only; shown to
 *   everyone. Nothing reads the message.
 *
 * The owner is always the session (via getGraphAccessToken or the route's
 * session email), never a body field.
 */
import "server-only"

import { SHAREPOINT_HOST } from "@/lib/config/endpoints"
import { getGraphAccessToken, type GraphTokenResult } from "@/lib/codex/m365Token"
import type { CodexLink } from "@/lib/codex/links"
import { M365_FEATURE_SCOPES, M365AuthError, type M365Feature } from "@/lib/m365/delegatedAuth"
import {
  classifyFileUrl,
  driveItemWebUrl,
  fileRef,
  mailLabel,
  MAIL_ID_RE,
  parseFileRef,
  parseTeamsMessageLink,
  readMail,
  resolveFileUrl,
} from "@/lib/m365/graphItems"
import { createFetchGraphTransport, type GraphTransport } from "@/lib/m365/graphTransport"
import { createPartnerGraphToken } from "@/lib/partner-ingest/graphToken"

export type M365LinkKind = "m365_mail" | "m365_message" | "m365_file"

export type M365Refusal = { status: number; error: string; message: string; connect_url?: string }
export type PreparedM365Link = { ok: true; kind: M365LinkKind; ref: string; label: string | null } | ({ ok: false } & M365Refusal)

/** What the person sees when their own Microsoft token isn't usable for `feature`. */
export function tokenRefusal(result: Exclude<GraphTokenResult, { ok: true }>, feature: M365Feature | null): M365Refusal {
  const connect_url = `/api/codex/m365/connect${feature ? `?feature=${feature}` : ""}`
  switch (result.reason) {
    case "not_signed_in":
      return { status: 401, error: "unauthorised", message: "Sign in again." }
    case "not_configured":
      return { status: 503, error: "not_configured", message: "Microsoft 365 isn't set up for this app yet." }
    case "not_connected":
      return { status: 409, error: "not_connected", message: "Connect your Microsoft 365 account first.", connect_url }
    case "consent_needed":
      return { status: 409, error: "consent_needed", message: "Allow Codex to read this in Microsoft 365 first.", connect_url }
    case "reconnect":
      return { status: 409, error: "reconnect", message: "Connect your Microsoft 365 account again.", connect_url }
  }
}

export type M365LinkDeps = {
  transport: GraphTransport
  userToken: (request: Request, scopes: readonly string[]) => Promise<GraphTokenResult>
  /** App-only token on the AssembledView app (Sites.Selected), or null when it isn't set up. */
  sitesToken: () => Promise<string | null>
  sharepointHost: string
}

let sitesTokenFn: (() => Promise<string>) | null = null
const LIVE: M365LinkDeps = {
  transport: createFetchGraphTransport(),
  userToken: getGraphAccessToken,
  sitesToken: async () => {
    const tenantId = process.env.M365_TENANT_ID?.trim()
    const clientId = process.env.M365_CLIENT_ID?.trim()
    const clientSecret = process.env.M365_CLIENT_SECRET?.trim()
    if (!tenantId || !clientId || !clientSecret) return null
    sitesTokenFn ??= createPartnerGraphToken({ credentials: { tenantId, clientId, clientSecret }, transport: createFetchGraphTransport() })
    return sitesTokenFn()
  },
  sharepointHost: SHAREPOINT_HOST,
}

const notFound = (what: string): PreparedM365Link => ({ ok: false, status: 404, error: "target_not_found", message: `Nothing to link: that ${what} was not found.` })

/** Check and resolve one m365_* link for the session's person. `label` is the caller's, if any. */
export async function prepareM365Link(
  request: Request,
  kind: M365LinkKind,
  raw: string,
  label: string | null,
  deps: M365LinkDeps = LIVE,
): Promise<PreparedM365Link> {
  try {
    if (kind === "m365_message") {
      const ref = parseTeamsMessageLink(raw)
      return ref ? { ok: true, kind, ref, label: label ?? "Teams message" } : { ok: false, status: 400, error: "invalid_ref", message: "Paste a Teams message link (Copy link on the message)." }
    }
    if (kind === "m365_mail") {
      if (!MAIL_ID_RE.test(raw)) return { ok: false, status: 400, error: "invalid_ref", message: "That is not a valid email." }
      const token = await deps.userToken(request, [M365_FEATURE_SCOPES.mail])
      if (!token.ok) return { ok: false, ...tokenRefusal(token, "mail") }
      const mail = await readMail(deps.transport, token.accessToken, raw)
      if (!mail) return notFound("email")
      return { ok: true, kind, ref: mail.id, label: label ?? mailLabel(mail) }
    }
    const place = classifyFileUrl(raw, deps.sharepointHost)
    if (!place) return { ok: false, status: 400, error: "invalid_ref", message: `Paste a file address or sharing link from ${deps.sharepointHost} or your OneDrive.` }
    let accessToken: string
    if (place.kind === "site") {
      if (!place.sitePath || !/^\/sites\/cli-/i.test(place.sitePath)) {
        return { ok: false, status: 400, error: "invalid_ref", message: "Only files on client sites (cli-…) can be linked for everyone. Use a web link for other sites." }
      }
      const t = await deps.sitesToken()
      if (!t) return { ok: false, status: 503, error: "not_configured", message: "SharePoint isn't set up for this app yet." }
      accessToken = t
    } else {
      const token = await deps.userToken(request, [M365_FEATURE_SCOPES.files])
      if (!token.ok) return { ok: false, ...tokenRefusal(token, "files") }
      accessToken = token.accessToken
    }
    const item = await resolveFileUrl(deps.transport, accessToken, place)
    if (!item) return notFound("file")
    // The item itself must sit on a client site, not only the pasted address (a share can point elsewhere).
    if (place.kind === "site" && !(item.siteUrl && /\/sites\/cli-[^/]+\/?$/i.test(item.siteUrl))) {
      return { ok: false, status: 400, error: "invalid_ref", message: "Only files on client sites (cli-…) can be linked for everyone. Use a web link for other sites." }
    }
    return { ok: true, kind, ref: fileRef(place.kind, item), label: label ?? item.name.replace(/[<>]/g, "").slice(0, 300) }
  } catch (error) {
    if (error instanceof M365AuthError) {
      console.warn(`Codex M365 link check refused: ${error.code}`)
      return { ok: false, status: 502, error: "m365_failed", message: "Microsoft 365 didn't answer. Try again." }
    }
    throw error
  }
}

/** True when only the link's owner may see what it points at (an email, a personal OneDrive file). */
export function isOwnerOnly(link: Pick<CodexLink, "to_kind" | "to_ref">): boolean {
  return link.to_kind === "m365_mail" || (link.to_kind === "m365_file" && link.to_ref.startsWith("me:"))
}

/**
 * Where an m365 link opens, for this viewer: an email's Outlook link and a
 * personal file only for their owner; a client site file for anyone who can
 * see the task; a Teams message is its own address. Null when it can't open.
 */
export async function m365OpenUrl(
  request: Request,
  link: Pick<CodexLink, "to_kind" | "to_ref" | "owner_email">,
  viewerEmail: string,
  deps: M365LinkDeps = LIVE,
): Promise<{ ok: true; url: string } | ({ ok: false } & M365Refusal)> {
  const gone = { ok: false as const, status: 404, error: "not_found", message: "That item can't be opened. It may have been deleted or moved somewhere you can't see." }
  if (link.to_kind === "m365_message") return parseTeamsMessageLink(link.to_ref) ? { ok: true, url: link.to_ref } : gone
  if (isOwnerOnly(link) && link.owner_email !== viewerEmail) return { ok: false, status: 403, error: "private", message: "Only the person who linked it can open it." }
  try {
    if (link.to_kind === "m365_mail") {
      const token = await deps.userToken(request, [M365_FEATURE_SCOPES.mail])
      if (!token.ok) return { ok: false, ...tokenRefusal(token, "mail") }
      const mail = await readMail(deps.transport, token.accessToken, link.to_ref)
      return mail?.web_link ? { ok: true, url: mail.web_link } : gone
    }
    if (link.to_kind === "m365_file") {
      const ref = parseFileRef(link.to_ref)
      if (!ref) return gone
      let accessToken: string | null
      if (ref.kind === "site") {
        accessToken = await deps.sitesToken()
        if (!accessToken) return { ok: false, status: 503, error: "not_configured", message: "SharePoint isn't set up for this app yet." }
      } else {
        const token = await deps.userToken(request, [M365_FEATURE_SCOPES.files])
        if (!token.ok) return { ok: false, ...tokenRefusal(token, "files") }
        accessToken = token.accessToken
      }
      const url = await driveItemWebUrl(deps.transport, accessToken, ref.driveId, ref.itemId)
      return url ? { ok: true, url } : gone
    }
    return gone
  } catch (error) {
    if (error instanceof M365AuthError) {
      console.warn(`Codex M365 open refused: ${error.code}`)
      return { ok: false, status: 502, error: "m365_failed", message: "Microsoft 365 didn't answer. Try again." }
    }
    throw error
  }
}
