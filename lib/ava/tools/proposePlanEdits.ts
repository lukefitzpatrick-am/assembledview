/**
 * propose_plan_edits (switch `ava_plan_edits`, create and edit pages, write tag; Q85-87):
 * the person's plain instruction ("push social out to the end of August",
 * "make March search $12k") becomes an edit card with each changed month
 * before and after. Nothing changes until the person presses Apply; the form
 * then works out fees and deliverables and the person presses Save. Months
 * already invoiced on the plan are refused (Q87). A write tag keeps it out of
 * a tainted chat, an unknown route and /tasks.
 *
 * Q776-781: it also adds new lines (add_line), copying a line's set-up from
 * the client's most recent published plan ("same targeting as normal"), and
 * widens the campaign dates when the lines run past them. One card per
 * instruction; the person presses Apply once.
 */
import { eq } from "drizzle-orm"

import { getDb, schema } from "@/db"
import { loadBilledMonthsBase } from "@/lib/finance/billedMonths/load"
import { toCents } from "@/lib/money/cents"

import {
  applyPlanEditOps,
  formatPlanEditCents,
  isPlanEditChannel,
  lineTotalCents,
  parsePlanEditOps,
  planEditFingerprint,
  PLAN_EDIT_CHANNEL_KEYS,
  PLAN_EDIT_CHANNELS,
  type PlanEditChannel,
  type PlanEditOp,
} from "../lineItems/planEditOps"
import { readSetupLine, readUsualSetup } from "../lineItems/usualSetup.server"
import { jsonContent } from "./helpers"
import { pageContextRoutePathname } from "./pageToolOffer"
import type AvaTool from "./types"

const EDIT_ROUTE = /^\/mediaplans\/mba\/([^/]+)\/edit\/?$/
const MONTH = { type: "string", description: "YYYY-MM" }
const ref = { channel: { type: "string", enum: PLAN_EDIT_CHANNEL_KEYS }, line: { type: "integer", description: "The line's number in its channel (1 is the first)." }, month: { type: "string", description: "YYYY-MM" } }

/** Dollars from the model become cents here; the ops never see a dollar figure. */
function toOps(raw: unknown): PlanEditOp[] | null {
  const ops = parsePlanEditOps(raw)
  if (!ops) return null
  return ops.map((op) => {
    // A set-up and its source come only from resolveCopies (read on the server), never from the model.
    const { setup: _setup, setupFrom: _setupFrom, ...o } = op as Record<string, unknown>
    const amount = typeof o.amount === "number" && Number.isFinite(o.amount) ? toCents(o.amount) : NaN
    return o.type === "set_month_budget" || o.type === "move_budget" || o.type === "add_line" ? ({ ...o, cents: amount } as PlanEditOp) : (o as PlanEditOp)
  })
}

/** The page's client: the saved plan's own client on the edit page, the picked client on create. */
async function pageClientName(mba: string | undefined, entities: Record<string, unknown> | undefined): Promise<string | null> {
  if (mba) {
    const rows = await getDb()
      .select({ name: schema.mediaPlanMasters.mpClientName })
      .from(schema.mediaPlanMasters)
      .where(eq(schema.mediaPlanMasters.mbaNumber, mba))
      .limit(1)
    return rows[0]?.name?.trim() || null
  }
  const name = entities?.clientName
  return typeof name === "string" && name.trim() ? name.trim() : null
}

/**
 * add_line with copyFrom: the set-up, buy type and rate come from that line of
 * the client's published plan, read here (never typed by the model). A buy
 * type or rate the person gave wins.
 */
async function resolveCopies(ops: PlanEditOp[], clientName: string | null): Promise<{ ops: PlanEditOp[]; refusals: string[] }> {
  const refusals: string[] = []
  const out: PlanEditOp[] = []
  for (const op of ops) {
    const o = op as Record<string, unknown>
    if (o.type !== "add_line" || o.copyFrom == null) {
      out.push(op)
      continue
    }
    const from = (o.copyFrom ?? {}) as Record<string, unknown>
    const mba = typeof from.mba === "string" ? from.mba.trim() : ""
    const line = Number(from.line)
    if (!clientName) {
      refusals.push("Pick the client on the form first, so I copy the set-up from that client's plans.")
      continue
    }
    if (!mba || !Number.isSafeInteger(line) || line < 1 || !isPlanEditChannel(o.channel)) {
      refusals.push("A copied set-up needs the earlier plan's MBA number and line.")
      continue
    }
    const hit = await readSetupLine(clientName, mba, o.channel, line)
    if (!hit) {
      refusals.push(`I couldn't find ${PLAN_EDIT_CHANNELS[o.channel].label} line ${line} on ${clientName}'s published plan ${mba}.`)
      continue
    }
    const { copyFrom: _copyFrom, ...rest } = o
    const buyType = typeof o.buyType === "string" && o.buyType.trim() ? o.buyType.trim().toLowerCase().replace(/\s+/g, "_") : hit.buyType
    out.push({
      ...rest,
      setup: hit.setup,
      setupFrom: mba,
      buyType: buyType || undefined,
      // The copied rate belongs to the copied buy type: a CPC rate never becomes a CPM rate.
      rate: typeof o.rate === "number" ? o.rate : buyType === hit.buyType ? hit.rate ?? undefined : undefined,
    } as PlanEditOp)
  }
  return { ops: out, refusals }
}

export const proposePlanEditsTool: AvaTool = {
  definition: {
    name: "propose_plan_edits",
    description:
      "Add or change the digital lines on the plan open on this page (search, social, programmatic, digital display, video, audio, BVOD) from the person's instruction, whatever words they use. First call with no ops to list the plan's lines, months and campaign dates; add usual: [channels] to see each channel's lines on the client's most recent published plan (its usual set-up). Then call once with every op for the whole instruction: one card, one Apply. add_line adds a line with one burst per whole month at a monthly budget; copyFrom copies that published line's set-up (platform, bid strategy, targeting, market, buying demo, creative), buy type and rate, never its budget. When a channel had more than one usual line, ask which (or whether to copy all). The campaign dates widen on the same card when lines run past them. Amounts are dollars exactly as the person gave them; 'inc fees' means includesFees true. Never work out fees, media or deliverables, and never invent a rate. Ask one short question instead of guessing when the client, months, budget, fees or channel is unclear (for example 'display' when the plan or client uses both programmatic and digital display).",
    input_schema: {
      type: "object",
      properties: {
        ops: {
          type: "array",
          maxItems: 40,
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["set_month_budget", "move_budget", "set_line_end", "set_burst_dates", "set_buy_type", "add_line"] },
              ...ref,
              amount: { type: "number", description: "Dollars. set_month_budget: the month's new budget. move_budget: the amount moved. add_line: the budget each month." },
              startMonth: { ...MONTH, description: "add_line: first month, YYYY-MM." },
              endMonth: { ...MONTH, description: "add_line: last month, YYYY-MM." },
              includesFees: { type: "boolean", description: "add_line: true when the budget includes fees ('inc fees'). Ask if the person didn't say." },
              copyFrom: {
                type: "object",
                description: "add_line: copy the set-up of this line from the client's published plan (from usual).",
                properties: { mba: { type: "string" }, line: { type: "integer" } },
                required: ["mba", "line"],
                additionalProperties: false,
              },
              from: { type: "object", properties: ref, required: ["channel", "line", "month"], additionalProperties: false },
              to: { type: "object", properties: ref, required: ["channel", "line", "month"], additionalProperties: false },
              end: { type: "string", description: "set_line_end: the new last day, YYYY-MM-DD (extends by whole months)." },
              start: { type: "string", description: "set_burst_dates: the burst's new start, YYYY-MM-DD." },
              buyType: { type: "string" },
              rate: { type: "number", description: "set_buy_type: only when the person gave a rate." },
            },
            required: ["type"],
            additionalProperties: false,
          },
        },
        usual: {
          type: "array",
          items: { type: "string", enum: PLAN_EDIT_CHANNEL_KEYS },
          description: "Channels to show the client's usual set-up for (their most recent published plan with that channel).",
        },
      },
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!context.roles.includes("admin")) return { content: "Only staff can edit plans.", isError: true }
    const lines = context.planLines
    if (!lines) {
      return { content: "Ava adds and edits lines on a plan's create or edit page. Open the plan first.", isError: true }
    }
    const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
    const rawOps = args.ops ?? []
    const ops = toOps(rawOps)
    if (!ops) return { content: "ops must be a list of at most 40 edits.", isError: true }
    const pathname = pageContextRoutePathname(context.pageContext)
    const mbaHit = pathname ? EDIT_ROUTE.exec(pathname)?.[1] : undefined
    const mba = mbaHit ? decodeURIComponent(mbaHit) : undefined
    const entities = (context.pageContext as { entities?: Record<string, unknown> } | undefined)?.entities
    let clientName: string | null
    try {
      clientName = await pageClientName(mba, entities)
    } catch {
      return { content: "I couldn't read this plan's client just now. Try again shortly.", isError: true }
    }
    if (ops.length === 0) {
      const usualFor = (Array.isArray(args.usual) ? args.usual : []).filter(isPlanEditChannel).slice(0, 11) as PlanEditChannel[]
      let usual: Record<string, unknown> | undefined
      if (usualFor.length > 0) {
        if (!clientName) return { content: "Pick the client on the form first; I read the usual set-up from that client's published plans.", isError: true }
        try {
          usual = {}
          for (const ch of usualFor) {
            const u = await readUsualSetup(clientName, ch)
            usual[ch] = u
              ? {
                  fromPlan: u.mba,
                  campaign: u.campaignName,
                  dates: `${u.start ?? "?"} to ${u.end ?? "?"}`,
                  lines: u.lines.map((l) => ({
                    line: l.line,
                    ...l.setup,
                    buyType: l.buyType || null,
                    rate: l.rate,
                    budget: `${formatPlanEditCents(l.totalCents)} over ${l.months} month${l.months === 1 ? "" : "s"}`,
                  })),
                }
              : `No published plan for ${clientName} has ${PLAN_EDIT_CHANNELS[ch].label} lines. Ask the person how to set it up.`
          }
        } catch {
          return { content: "I couldn't read the client's earlier plans just now. Try again shortly.", isError: true }
        }
      }
      return {
        content: jsonContent({
          client: clientName,
          campaignDates: context.planCampaign ? `${context.planCampaign.start} to ${context.planCampaign.end}` : "not set yet",
          ...(usual ? { usual } : {}),
          lines: lines.map((l) => ({
            channel: l.channel,
            line: l.n,
            name: `${PLAN_EDIT_CHANNELS[l.channel].label} line ${l.n}${l.label ? ` (${l.label})` : ""}`,
            buyType: l.buyType,
            bursts: l.bursts.map((b) => `${b.start} to ${b.end}: ${formatPlanEditCents(b.cents)}`),
          })),
          note: "Now call again with every op for the instruction. If it could mean more than one line or channel, ask the person which.",
        }),
      }
    }

    // Q87: months invoiced on the published plan are refused. A read that fails stops the card.
    let invoiced = new Set<string>()
    if (mba) {
      try {
        const { invoiced: months, lockedMonths } = await loadBilledMonthsBase(getDb(), { mbaNumber: mba })
        invoiced = new Set([...months.map((m) => m.month), ...lockedMonths].map((m) => m.slice(0, 7)))
      } catch {
        return { content: "I couldn't check which months are invoiced on this plan, so I can't propose edits. Try again shortly.", isError: true }
      }
    }

    let copied: Awaited<ReturnType<typeof resolveCopies>>
    try {
      copied = await resolveCopies(ops, clientName)
    } catch {
      return { content: "I couldn't read the client's earlier plan just now. Try again shortly.", isError: true }
    }
    const result = applyPlanEditOps(lines, copied.ops, invoiced, context.planCampaign ?? null)
    const { changes, campaign } = result
    const refusals = [...copied.refusals, ...result.refusals]
    if (changes.length === 0) {
      return { content: jsonContent({ applied: 0, refused: refusals, note: "Nothing to show on a card. Tell the person why in plain words." }), isError: true }
    }
    const channels = [...new Set(changes.map((c) => c.channel))]
    context.capturedPlanEdits = {
      createdAt: Date.now(),
      fingerprints: Object.fromEntries(channels.map((ch) => [ch, planEditFingerprint(lines.filter((l) => l.channel === ch))])),
      changes,
      refusals,
      campaign,
    }
    return {
      content: jsonContent({
        ...(campaign ? { campaignDates: `${campaign.start} to ${campaign.end}` } : {}),
        changes: changes.map((c) => ({
          line: `${c.before.bursts.length === 0 ? "New " : ""}${PLAN_EDIT_CHANNELS[c.channel].label} line ${c.n}`,
          before: formatPlanEditCents(lineTotalCents(c.before)),
          after: formatPlanEditCents(lineTotalCents(c.after)),
        })),
        refused: refusals,
        note: "Nothing is changed yet. The person checks the card and presses Apply, then Save. Say so in one or two sentences, and give any refusals in plain words. Do not repeat the figures.",
      }),
    }
  },
}
