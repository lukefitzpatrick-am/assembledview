/**
 * propose_codex_task (switch `ava_task_proposals`, write tag): AVA prepares a
 * Tasks item; the app resolves the client and signs the proposal; nothing is
 * created here. The chat shows a card, and only the person's Create press
 * makes the task (POST /api/ava/actions/confirm). A write tag keeps it out of
 * a tainted chat, an unknown route and /tasks.
 */
import { getClientDisplayName, slugifyClientNameForUrl } from "@/lib/clients/slug"
import { getCachedClients } from "@/lib/finance/xanoReferenceCache"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { clientIdForMba } from "@/lib/pacing/relabel/match/load"

import { signProposal } from "../actions/proposalToken"
import type { CodexTaskProposal } from "../actions/types"
import { asRecord, asString, jsonContent } from "./helpers"
import type AvaTool from "./types"
import type { AvaToolContext } from "./types"

/** A calendar day YYYY-MM-DD: month 01 to 12, day 01 to 31. */
const YMD = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type ClientRow = { id: number; name: string }

/** The client by MBA first, then by name or slug (page context last). */
export function pickClient(clients: readonly Record<string, unknown>[], want: string | undefined, byMbaId: number | null): ClientRow | null {
  const rows = clients
    .map((c) => ({ id: Number(c.id), name: getClientDisplayName(c) }))
    .filter((c) => Number.isInteger(c.id) && c.id > 0)
  if (byMbaId != null) return rows.find((c) => c.id === byMbaId) ?? null
  const w = want?.trim()
  if (!w) return null
  const slug = slugifyClientNameForUrl(w)
  return rows.find((c) => c.name.toLowerCase() === w.toLowerCase() || slugifyClientNameForUrl(c.name) === slug) ?? null
}

/** Validates the model's fields; the error is user-ready. */
export function checkTaskFields(
  args: { title?: string; dueOn?: string; assigneeEmail?: string },
  today: string,
): { ok: true; title: string; dueOn: string | null; assignee: string | null } | { ok: false; error: string } {
  const title = args.title?.trim() ?? ""
  if (!title) return { ok: false, error: "A task needs a title." }
  if (title.length > 200) return { ok: false, error: "Keep the task title under 200 characters." }
  const dueOn = args.dueOn?.trim() || null
  if (dueOn && !YMD.test(dueOn)) return { ok: false, error: "Give the due date as YYYY-MM-DD." }
  if (dueOn && dueOn < today) return { ok: false, error: "That due date is in the past." }
  const assignee = args.assigneeEmail?.trim().toLowerCase() || null
  if (assignee && !EMAIL.test(assignee)) return { ok: false, error: "The assignee must be an email address." }
  return { ok: true, title, dueOn, assignee }
}

function lastUserAsk(context: AvaToolContext): string | null {
  return context.lastUserMessage?.slice(0, 4000) ?? null
}

export const proposeCodexTaskTool: AvaTool = {
  definition: {
    name: "propose_codex_task",
    description:
      "Propose one Tasks item for the person to confirm: a title, the client (or a plan's MBA, which gives the client), an optional due date and assignee (default: the person). Creates nothing: the chat shows a card and the task is made only when the person presses Create. Use when the person asks for a task or a to-do, one proposal per task.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short, plain task title." },
        mba: { type: "string", description: "The plan's MBA number, when the task is about a plan." },
        client: { type: "string", description: "Client name when no MBA. Defaults to the page's client." },
        dueOn: { type: "string", description: "Due date YYYY-MM-DD (optional)." },
        assigneeEmail: { type: "string", description: "Who does it. Default: the person asking." },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!context.roles.includes("admin")) return { content: "Only staff can propose tasks.", isError: true }
    const me = context.userEmail?.trim().toLowerCase()
    if (!me || !context.userSub) return { content: "I can't tell who you are, so I can't propose a task.", isError: true }
    const args = asRecord(input)
    const fields = checkTaskFields(
      { title: asString(args.title), dueOn: asString(args.dueOn), assigneeEmail: asString(args.assigneeEmail) },
      getMelbourneTodayISO(),
    )
    if (!fields.ok) return { content: fields.error, isError: true }
    const named = asString(args.client)?.trim()
    // The page's plan is the default only when the person named no client.
    const mba = asString(args.mba)?.trim() || (named ? null : context.mbaNumber?.trim()) || null
    const byMbaId = mba ? await clientIdForMba(mba) : null
    if (mba && byMbaId == null) return { content: `I can't find plan ${mba}.`, isError: true }
    const client = pickClient(await getCachedClients(), asString(args.client) ?? context.clientSlug, byMbaId)
    if (!client) return { content: "Which client is this task for? Name the client or the plan's MBA.", isError: true }
    const data: CodexTaskProposal = {
      title: fields.title,
      clientId: client.id,
      clientName: client.name,
      mbaNumber: mba,
      dueOn: fields.dueOn,
      assigneeEmail: fields.assignee ?? me,
    }
    const token = signProposal({ action: "codex_task_create", sub: context.userSub, email: me, ask: lastUserAsk(context), data })
    if (!token) return { content: "Task proposals aren't set up on this deployment (no signing key).", isError: true }
    context.capturedActionProposal = { action: "codex_task_create", summary: data, token }
    return {
      content: jsonContent({
        proposed: { title: data.title, client: data.clientName, plan: data.mbaNumber, due: data.dueOn, assignee: data.assigneeEmail },
        note: "Not created yet. The person sees a card and presses Create to make it. Say so in one sentence; do not say it is done.",
      }),
    }
  },
}
