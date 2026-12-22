/**
 * draft_plan_outline (switch `ava_plan_drafts`, create page only, write tag, R7):
 * AVA turns the person's plain instruction into an outline card. Nothing is
 * saved. The card's Fill form press sets the client, dates, campaign budget,
 * channel switches and per-channel targets on the create form, and adds digital lines (search,
 * social, programmatic, digital display, video, audio, BVOD; monthly bursts); the person checks
 * them and presses Save draft. A write tag keeps it out of a
 * tainted chat, an unknown route and /tasks.
 */
import { getCachedClients } from "@/lib/finance/xanoReferenceCache"

import { checkPlanOutline, PLAN_OUTLINE_CHANNELS } from "../planOutline"
import { asRecord, asString, jsonContent } from "./helpers"
import { pickClient } from "./proposeCodexTask"
import type AvaTool from "./types"

export const draftPlanOutlineTool: AvaTool = {
  definition: {
    name: "draft_plan_outline",
    description:
      "Draft a plan outline from the person's instruction (client, dates, a budget per channel). Shows a card; saves nothing. Follow the instruction only: use an earlier plan's rates or targeting only when the person asks for 'same as last time', and then read them with get_media_plan_summary or search_line_items and name that plan's MBA in ratesFrom. Never guess a rate: leave it out and the card shows 'you fill'. Budgets exclude fees unless the person says they include fees; don't ask. If dates or the budget split are missing, ask the person one question first. A channel whose lines come from an attached publisher schedule takes fromFile: true and no budget.",
    input_schema: {
      type: "object",
      properties: {
        client: { type: "string", description: "Client name as the person gave it." },
        campaignName: { type: "string" },
        startDate: { type: "string", description: "Campaign start, YYYY-MM-DD." },
        endDate: { type: "string", description: "Campaign end, YYYY-MM-DD." },
        budgetsIncludeFees: { type: "boolean", description: "True only when the person said the budgets include fees. Leave out otherwise: budgets exclude fees." },
        lines: {
          type: "array",
          items: {
            type: "object",
            properties: {
              channel: { type: "string", enum: [...PLAN_OUTLINE_CHANNELS] },
              monthlyBudget: { type: "number", description: "Dollars per month, as the person gave it." },
              totalBudget: { type: "number", description: "Dollars for the whole line, when given as a total." },
              startDate: { type: "string", description: "Only when the line runs on other dates than the campaign." },
              endDate: { type: "string" },
              buyType: { type: "string" },
              platform: { type: "string" },
              rates: {
                type: "object",
                properties: { cpm: { type: "number" }, cpc: { type: "number" }, cpv: { type: "number" } },
                additionalProperties: false,
              },
              ratesFrom: { type: "string", description: "'instruction', or the earlier plan's MBA number." },
              fromFile: { type: "boolean", description: "Lines come from an attached publisher schedule." },
            },
            required: ["channel"],
            additionalProperties: false,
          },
        },
      },
      required: ["client", "startDate", "endDate", "lines"],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!context.roles.includes("admin")) return { content: "Only staff can draft plans.", isError: true }
    const args = asRecord(input)
    const clients = await getCachedClients()
    const client = pickClient(clients, asString(args.client), null)
    if (!client) return { content: `I can't find a client called "${asString(args.client) ?? ""}". Ask the person which client.`, isError: true }
    const checked = checkPlanOutline(args, client.name)
    if (!checked.ok) return { content: checked.error, isError: true }
    context.capturedPlanOutline = { ...checked.outline, clientId: client.id }
    const o = checked.outline
    return {
      content: jsonContent({
        outline: {
          client: client.name,
          dates: `${o.startDate} to ${o.endDate}`,
          budgetsIncludeFees: o.budgetsIncludeFees,
          lines: o.lines.map((l) => ({ channel: l.label, months: l.months, totalCents: l.totalCents, youFill: l.youFill })),
          campaignBudgetCents: o.campaignBudgetCents,
        },
        note: "Nothing is saved. The person checks the card and presses Fill form, which adds the digital lines (search, social, programmatic, digital display, video, audio and BVOD); they check them, add the other lines and save the draft. Say so in one or two sentences. Do not repeat the figures.",
      }),
    }
  },
}
