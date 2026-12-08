/**
 * AVA's one Outlook writer (C-200 named server writer, R8): saves an email AVA
 * proposed as a draft in the signed-in person's own mailbox, only after they
 * confirmed it. The token comes from Codex's `getGraphAccessToken`, which
 * reads the session itself, with Mail.ReadWrite only. Never sends: the person
 * sends from Outlook (INVARIANTS).
 */
import "server-only"

import { MS_GRAPH_BASE_URL } from "@/lib/config/endpoints"
import { createFetchGraphTransport, type GraphTransport } from "@/lib/m365/graphTransport"

import type { MailDraftProposal } from "./types"

export const MAIL_DRAFT_SCOPES = ["Mail.ReadWrite"] as const

/** The shape of Codex's `getGraphAccessToken`, loaded lazily (it pulls in the Auth0 client). */
type TokenFn = (
  request: Request,
  scopes: readonly string[],
) => Promise<{ ok: true; accessToken: string } | { ok: false; reason: string }>

export type MailDraftResult = { ok: true; id: string; webLink: string | null } | { ok: false; error: string }

const TOKEN_REFUSAL: Record<string, string> = {
  not_signed_in: "Sign in again, then press Save draft.",
  not_configured: "Microsoft 365 isn't set up for this app yet.",
  not_connected: "Connect Microsoft 365 in Tasks first, then ask Ava again.",
  consent_needed: "Connect Microsoft 365 again in Tasks to allow drafts, then ask Ava again.",
  reconnect: "Connect Microsoft 365 again in Tasks, then ask Ava again.",
}

const recipients = (list: readonly string[]) => list.map((address) => ({ emailAddress: { address } }))

/** The Graph body for a draft: plain text, no attachments, saved to Drafts (POST /me/messages never sends). */
export function graphDraftBody(p: MailDraftProposal) {
  return {
    subject: p.subject,
    body: { contentType: "Text", content: p.body },
    toRecipients: recipients(p.to),
    ccRecipients: recipients(p.cc),
  }
}

export async function saveOutlookDraft(
  p: MailDraftProposal,
  request: Request,
  deps: { token?: TokenFn; transport?: GraphTransport } = {},
): Promise<MailDraftResult> {
  let tokenFn = deps.token
  if (!tokenFn) {
    const { getGraphAccessToken } = await import("@/lib/codex/m365Token")
    tokenFn = getGraphAccessToken
  }
  const token = await tokenFn(request, MAIL_DRAFT_SCOPES)
  if (!token.ok) return { ok: false, error: TOKEN_REFUSAL[token.reason] ?? "Microsoft 365 refused the draft." }
  const res = await (deps.transport ?? createFetchGraphTransport())({
    method: "POST",
    url: `${MS_GRAPH_BASE_URL}/me/messages`,
    headers: { Authorization: `Bearer ${token.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(graphDraftBody(p)),
  })
  if (res.status !== 201) {
    // Only the status is logged: no token, no mail content.
    console.error("[AVA] Outlook draft refused", { status: res.status })
    return { ok: false, error: "Outlook didn't save the draft. Try again." }
  }
  let json: { id?: unknown; webLink?: unknown } = {}
  try {
    json = JSON.parse(res.bodyText) as typeof json
  } catch {
    // A 201 with an unreadable body still saved the draft.
  }
  return {
    ok: true,
    id: typeof json.id === "string" ? json.id : "",
    webLink: typeof json.webLink === "string" && json.webLink.startsWith("https://") ? json.webLink : null,
  }
}
