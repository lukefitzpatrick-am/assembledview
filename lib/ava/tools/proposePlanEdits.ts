/**
 * propose_plan_edits (switch `ava_plan_edits`, create and edit pages, write tag; Q85-87):
 * the person's plain instruction ("push social out to the end of August",
 * "make March search $12k") becomes an edit card with each changed month
 * before and after. Nothing changes until the person presses Apply; the form
 * then works out fees and deliverables and the person presses Save. Months
 * already invoiced on the plan are refused (Q87). A write tag keeps it out of
 * a tainted chat, an unknown route and /tasks.
 */
import { getDb } from "@/db"
import { loadBilledMonthsBase } from "@/lib/finance/billedMonths/load"
import { toCents } from "@/lib/money/cents"

import {
  applyPlanEditOps,
  formatPlanEditCents,
  lineTotalCents,
  parsePlanEditOps,
  planEditFingerprint,
  PLAN_EDIT_CHANNEL_KEYS,
  PLAN_EDIT_CHANNELS,
  type PlanEditOp,
} from "../lineItems/planEditOps"
import { jsonContent } from "./helpers"
import { pageContextRoutePathname } from "./pageToolOffer"
import type AvaTool from "./types"

const EDIT_ROUTE = /^\/mediaplans\/mba\/([^/]+)\/edit\/?$/
const ref = { channel: { type: "string", enum: PLAN_EDIT_CHANNEL_KEYS }, line: { type: "integer", description: "The line's number in its channel (1 is the first)." }, month: { type: "string", description: "YYYY-MM" } }

/** Dollars from the model become cents here; the ops never see a dollar figure. */
function toOps(raw: unknown): PlanEditOp[] | null {
  const ops = parsePlanEditOps(raw)
  if (!ops) return null
  return ops.map((op) => {
    const o = op as Record<string, unknown>
    const amount = typeof o.amount === "number" && Number.isFinite(o.amount) ? toCents(o.amount) : NaN
    return o.type === "set_month_budget" || o.type === "move_budget" ? ({ ...o, cents: amount } as PlanEditOp) : op
  })
}

export const proposePlanEditsTool: AvaTool = {
  definition: {
    name: "propose_plan_edits",
    description:
      "Change the digital lines on the plan open on this page (search, social, programmatic, digital display, video, audio, BVOD) from the person's instruction. Call with no ops first to list the lines and their months. Shows an edit card with each month before and after; nothing changes until the person presses Apply, and they still press Save. Amounts are dollars exactly as the person gave them; never work out fees, media or deliverables, and never set a rate the person didn't give. If a line is ambiguous, ask which one instead of guessing.",
    input_schema: {
      type: "object",
      properties: {
        ops: {
          type: "array",
          maxItems: 40,
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["set_month_budget", "move_budget", "set_line_end", "set_burst_dates", "set_buy_type"] },
              ...ref,
              amount: { type: "number", description: "Dollars. set_month_budget: the month's new budget. move_budget: the amount moved." },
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
      },
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!context.roles.includes("admin")) return { content: "Only staff can edit plans.", isError: true }
    const lines = context.planLines
    if (!lines || lines.length === 0) {
      return { content: "There are no digital lines switched on in the plan open on this page. Ava edits lines on a plan's create or edit page.", isError: true }
    }
    const rawOps = (input && typeof input === "object" ? (input as Record<string, unknown>).ops : undefined) ?? []
    const ops = toOps(rawOps)
    if (!ops) return { content: "ops must be a list of at most 40 edits.", isError: true }
    if (ops.length === 0) {
      return {
        content: jsonContent({
          lines: lines.map((l) => ({
            channel: l.channel,
            line: l.n,
            name: `${PLAN_EDIT_CHANNELS[l.channel].label} line ${l.n}${l.label ? ` (${l.label})` : ""}`,
            buyType: l.buyType,
            bursts: l.bursts.map((b) => `${b.start} to ${b.end}: ${formatPlanEditCents(b.cents)}`),
          })),
          note: "Now call again with the ops. If the instruction could mean more than one line, ask the person which.",
        }),
      }
    }

    // Q87: months invoiced on the published plan are refused. A read that fails stops the card.
    let invoiced = new Set<string>()
    const pathname = pageContextRoutePathname(context.pageContext)
    const mba = pathname ? EDIT_ROUTE.exec(pathname)?.[1] : undefined
    if (mba) {
      try {
        const { invoiced: months, lockedMonths } = await loadBilledMonthsBase(getDb(), { mbaNumber: decodeURIComponent(mba) })
        invoiced = new Set([...months.map((m) => m.month), ...lockedMonths].map((m) => m.slice(0, 7)))
      } catch {
        return { content: "I couldn't check which months are invoiced on this plan, so I can't propose edits. Try again shortly.", isError: true }
      }
    }

    const { changes, refusals } = applyPlanEditOps(lines, ops, invoiced)
    if (changes.length === 0) {
      return { content: jsonContent({ applied: 0, refused: refusals, note: "Nothing to show on a card. Tell the person why in plain words." }), isError: true }
    }
    const channels = [...new Set(changes.map((c) => c.channel))]
    context.capturedPlanEdits = {
      createdAt: Date.now(),
      fingerprints: Object.fromEntries(channels.map((ch) => [ch, planEditFingerprint(lines.filter((l) => l.channel === ch))])),
      changes,
      refusals,
    }
    return {
      content: jsonContent({
        changes: changes.map((c) => ({
          line: `${PLAN_EDIT_CHANNELS[c.channel].label} line ${c.n}`,
          before: formatPlanEditCents(lineTotalCents(c.before)),
          after: formatPlanEditCents(lineTotalCents(c.after)),
        })),
        refused: refusals,
        note: "Nothing is changed yet. The person checks the card and presses Apply, then Save. Say so in one or two sentences, and give any refusals in plain words. Do not repeat the figures.",
      }),
    }
  },
}
