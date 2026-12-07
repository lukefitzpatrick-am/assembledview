/**
 * save_client_brain (Q82): proposes a brain; writes nothing. The chat shows
 * a card with the full text and the person's Save press writes it through
 * /api/ava/actions/confirm (ava_action_log). Its tag (`proposalOnly`) keeps
 * it offered in a chat a brain read locked, and the route lets its card out
 * of a tainted turn: the card, not the model, is the confirm.
 */
import type AvaTool from "./types"
import { fetchClientById } from "@/lib/clients/fetchClientById"
import { getClientDisplayName } from "@/lib/clients/slug"
import { isMarkerApplied } from "@/lib/db/markers"
import {
  CLIENT_LINK_FIELDS,
  type ClientLinkField,
} from "@/lib/types/clientProfile"
import { signProposal } from "../actions/proposalToken"
import type { ClientBrainProposal } from "../actions/types"
import { asRecord, asString, jsonContent } from "./helpers"

/** The card signs the whole text; a longer brain is refused rather than cut. */
export const MAX_BRAIN_CHARS = 60_000

function linkValue(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : ""
}

export const saveClientBrainTool: AvaTool = {
  definition: {
    name: "save_client_brain",
    description:
      "Propose saving a client's marketing brain markdown and optionally profile links. Saves nothing: the chat shows the person a card with the full text and it is saved only when they press Save. Will not overwrite a non-empty link unless overwrite_links is true.",
    input_schema: {
      type: "object",
      properties: {
        client_id: {
          type: "number",
          description: "Numeric client id.",
        },
        client_brain: {
          type: "string",
          description: "Full marketing brain markdown document.",
        },
        links: {
          type: "object",
          description:
            "Optional partial link updates (website, facebook_url, instagram_url, linkedin_url, tiktok_url).",
          properties: {
            website: { type: "string" },
            facebook_url: { type: "string" },
            instagram_url: { type: "string" },
            linkedin_url: { type: "string" },
            tiktok_url: { type: "string" },
          },
          additionalProperties: false,
        },
        overwrite_links: {
          type: "boolean",
          description:
            "If true, allow replacing non-empty existing link fields. Default false.",
        },
      },
      required: ["client_id", "client_brain"],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!context.roles.includes("admin")) {
      return { content: "save_client_brain is admin-only.", isError: true }
    }
    const me = context.userEmail?.trim().toLowerCase()
    if (!me || !context.userSub) return { content: "I can't tell who you are, so I can't propose a save.", isError: true }
    const args = asRecord(input)
    const clientId = Number(args.client_id)
    if (!Number.isInteger(clientId) || clientId <= 0) {
      return { content: "client_id must be a positive whole number.", isError: true }
    }
    const brain = asString(args.client_brain)
    if (brain == null || !brain.trim()) return { content: "client_brain is required.", isError: true }
    if (brain.length > MAX_BRAIN_CHARS) {
      return { content: `That brain is over ${MAX_BRAIN_CHARS.toLocaleString("en-AU")} characters. Shorten it and try again.`, isError: true }
    }
    // The Save press is logged in ava_action_log (0131); without it there is nowhere to record it.
    if (!(await isMarkerApplied("0131_ava_action_log"))) {
      return { content: "Brain saves need the Ava action log (migration 0131), which isn't applied yet.", isError: true }
    }
    const existing = await fetchClientById(clientId)
    if (!existing) return { content: `No client found for id ${clientId}.`, isError: true }
    const overwriteLinks = args.overwrite_links === true
    const linksArg = asRecord(args.links)
    const links: Partial<Record<ClientLinkField, string>> = {}
    const skipped: ClientLinkField[] = []
    const replaces: ClientLinkField[] = []
    for (const field of CLIENT_LINK_FIELDS) {
      const next = linkValue(linksArg[field])
      if (!next) continue
      const current = linkValue(existing[field])
      if (current && current !== next && !overwriteLinks) skipped.push(field)
      else {
        links[field] = next
        if (current && current !== next) replaces.push(field)
      }
    }
    const data: ClientBrainProposal = { clientId, clientName: getClientDisplayName(existing), brain, links, overwriteLinks }
    const token = signProposal({ action: "client_brain_save", sub: context.userSub, email: me, ask: context.lastUserMessage ?? null, data })
    if (!token) return { content: "I can't put this brain on a card: either brain saves aren't set up here (no signing key) or it is too long for one save. Shorten it and try again.", isError: true }
    context.capturedActionProposal = { action: "client_brain_save", summary: { clientName: data.clientName, brain, links, replaces }, token }
    return {
      content: jsonContent({
        proposed: { client: data.clientName, characters: brain.length, links: Object.keys(links), skipped_links: skipped },
        note: "Not saved yet. The person sees the full text on a card and presses Save to keep it. Say so in one sentence; do not say it is saved.",
      }),
    }
  },
}
