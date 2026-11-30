/**
 * propose_mail_draft (switch `ava_mail_drafts`, write tag, R8): AVA prepares
 * an email; the app checks and signs it; nothing is saved here. The chat shows
 * a card, and only the person's "Save draft in Outlook" press saves it to
 * their own Drafts (POST /api/ava/actions/confirm). Never sends.
 */
import { signProposal } from "../actions/proposalToken"
import type { MailDraftProposal } from "../actions/types"
import { asRecord, asString, jsonContent } from "./helpers"
import type AvaTool from "./types"

const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/
const MAX_RECIPIENTS = 20

function addresses(raw: unknown): string[] | null {
  if (raw == null) return []
  if (!Array.isArray(raw)) return null
  const out = raw.map((a) => (typeof a === "string" ? a.trim().toLowerCase() : ""))
  return out.every((a) => EMAIL.test(a)) ? [...new Set(out)] : null
}

/** The draft's fields, checked: at least one recipient, real addresses, a subject and a body within Outlook's limits. */
export function checkMailDraft(input: Record<string, unknown>): { ok: true; draft: MailDraftProposal } | { ok: false; error: string } {
  const to = addresses(input.to)
  const cc = addresses(input.cc)
  if (!to || !cc) return { ok: false, error: "Each recipient must be one email address." }
  if (to.length === 0) return { ok: false, error: "Who is the email to?" }
  if (to.length + cc.length > MAX_RECIPIENTS) return { ok: false, error: `At most ${MAX_RECIPIENTS} recipients.` }
  const subject = asString(input.subject)?.trim() ?? ""
  if (!subject || subject.length > 255) return { ok: false, error: "Give a subject of up to 255 characters." }
  const body = asString(input.body)?.trim() ?? ""
  if (!body || body.length > 20_000) return { ok: false, error: "Give a body of up to 20,000 characters." }
  return { ok: true, draft: { to, cc, subject, body } }
}

export const proposeMailDraftTool: AvaTool = {
  definition: {
    name: "propose_mail_draft",
    description:
      "Staff only. Prepare an email for the person to save as a draft in their own Outlook. Saves nothing: the person sees a card and presses Save draft in Outlook, then reviews and sends it from Outlook themselves. Use real addresses the person gave or that a tool returned; never guess one. Plain text body.",
    input_schema: {
      type: "object",
      properties: {
        to: { type: "array", items: { type: "string" }, description: "Recipient email addresses." },
        cc: { type: "array", items: { type: "string" }, description: "Copy email addresses." },
        subject: { type: "string" },
        body: { type: "string", description: "Plain text, signed off as the person." },
      },
      required: ["to", "subject", "body"],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!context.roles.includes("admin")) return { content: "Only staff can draft emails.", isError: true }
    const me = context.userEmail?.trim().toLowerCase()
    if (!me || !context.userSub) return { content: "I can't tell who you are, so I can't draft an email.", isError: true }
    const checked = checkMailDraft(asRecord(input))
    if (!checked.ok) return { content: checked.error, isError: true }
    const { draft } = checked
    const token = signProposal({
      action: "m365_mail_draft",
      sub: context.userSub,
      email: me,
      ask: context.lastUserMessage?.trim() || null,
      data: draft,
    })
    if (!token) return { content: "Email drafts aren't set up on this deployment (no signing key).", isError: true }
    context.capturedActionProposal = {
      action: "m365_mail_draft",
      summary: { to: draft.to, cc: draft.cc, subject: draft.subject, preview: draft.body.slice(0, 280) },
      token,
    }
    return {
      content: jsonContent({
        proposed: { to: draft.to, cc: draft.cc, subject: draft.subject },
        note: "Not saved yet. The person sees a card and presses Save draft in Outlook; they send it from Outlook. Say so in one sentence; do not say it is sent or saved.",
      }),
    }
  },
}
