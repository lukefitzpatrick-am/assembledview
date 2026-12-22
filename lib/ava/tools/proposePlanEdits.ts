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
import { fetchPublishersFromPostgres } from "@/lib/data/readPublishers"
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
  PLAN_SETUP_LABELS,
  publisherFieldOf,
  setupFromWords,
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
    // setupFrom is set only by resolveCopies (read on the server). A set-up the person gave is text, this channel's fields only.
    const { setup, setupFrom: _setupFrom, ...o } = op as Record<string, unknown>
    const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? toCents(v) : NaN)
    const amount = cents(o.amount)
    if (o.type === "add_line") {
      const months = Array.isArray(o.months)
        ? (o.months as unknown[]).slice(0, 30).map((m) => {
            const r = (m ?? {}) as Record<string, unknown>
            return { month: String(r.month ?? ""), cents: cents(r.amount) }
          })
        : undefined
      const words = isPlanEditChannel(o.channel) ? setupFromWords(o.channel, setup) : {}
      return { ...o, cents: amount, ...(months ? { months } : {}), setup: words } as PlanEditOp
    }
    return o.type === "set_month_budget" || o.type === "move_budget" ? ({ ...o, cents: amount } as PlanEditOp) : (o as PlanEditOp)
  })
}

/** The publisher flag that puts a publisher in each channel's platform list (as lib/api's getPublishersFor*). */
const PUBLISHER_FLAG: Record<PlanEditChannel, string> = {
  search: "pub_search",
  socialMedia: "pub_socialmedia",
  progDisplay: "pub_progdisplay",
  progVideo: "pub_progvideo",
  progBvod: "pub_progbvod",
  progAudio: "pub_progaudio",
  progOoh: "pub_progooh",
  digiDisplay: "pub_digidisplay",
  digiVideo: "pub_digivideo",
  digiAudio: "pub_digiaudio",
  bvod: "pub_bvod",
}

/**
 * A platform (or, on digital display, video, audio and BVOD, a publisher) the person named ("Meta")
 * becomes the publisher list's own spelling, so the form's picker shows it. One not on the list is left
 * blank with a note. Runs before copies merge in, so it checks only what the person said.
 */
async function matchPlatforms(ops: PlanEditOp[], readPublishers = fetchPublishersFromPostgres): Promise<string[]> {
  const notes: string[] = []
  const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, " ")
  // shortcut: a few everyday names for the same publisher; add more when people use them.
  const ALIAS: Record<string, string> = { facebook: "meta", instagram: "meta", "facebook and instagram": "meta", google: "google", "google ads": "google" }
  let publishers: Record<string, unknown>[] | null = null
  for (const op of ops) {
    const o = op as Record<string, unknown> & { setup?: Record<string, unknown> }
    if (o.type !== "add_line" || !isPlanEditChannel(o.channel)) continue
    const key = publisherFieldOf(o.channel)
    const named = o.setup?.[key]
    if (typeof named !== "string" || named === "") continue
    publishers ??= await readPublishers()
    const flag = PUBLISHER_FLAG[o.channel]
    const names = publishers.filter((p) => Boolean(p[flag])).map((p) => String(p.publisher_name ?? "").trim()).filter(Boolean)
    const want = norm(named)
    const hit = names.find((n) => norm(n) === want) ?? names.find((n) => norm(n) === ALIAS[want])
    if (hit) o.setup = { ...o.setup, [key]: hit }
    else {
      notes.push(`"${named}" isn't in the ${PLAN_EDIT_CHANNELS[o.channel].label} ${key} list, so the ${key} is left blank. Pick it on the line.`)
      o.setup = { ...o.setup, [key]: "" }
    }
  }
  return notes
}

/** Each channel's set-up fields, as the form names them: what Ava checks for before the card. */
const fieldsOf = (ch: PlanEditChannel) => (PLAN_EDIT_CHANNELS[ch].fields as readonly (keyof typeof PLAN_SETUP_LABELS)[]).map((k) => `${k} (${PLAN_SETUP_LABELS[k]})`)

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
      // A field the person gave in words wins over the copied one.
      setup: { ...hit.setup, ...((o.setup as Record<string, unknown> | undefined) ?? {}) },
      setupFrom: mba,
      buyType: buyType || undefined,
      // The copied rate belongs to the copied buy type: a CPC rate never becomes a CPM rate.
      rate: typeof o.rate === "number" ? o.rate : buyType === hit.buyType ? hit.rate ?? undefined : undefined,
    } as PlanEditOp)
  }
  return { ops: out, refusals }
}

export { matchPlatforms as matchPlatformsForTest }

export const proposePlanEditsTool: AvaTool = {
  definition: {
    name: "propose_plan_edits",
    description:
      "Add or change the digital lines on the plan open on this page (search, social, programmatic, digital display, video, audio, BVOD) from the person's instruction, whatever words they use. First call with no ops to list the plan's client, lines, months, campaign dates and each channel's set-up fields; add usual: [channels] to see each channel's lines on the client's most recent published plan (its usual set-up). Then call once with every op for the whole instruction: one card, one Apply. add_line adds a line with one burst per whole month: give months (each month and its amount) when the budget changes month to month, or startMonth, endMonth and amount when it's the same each month. One line per market, city or audience the person splits by. setup holds the line's set-up in the person's words (platform, bid_strategy, creative_targeting, market, buying_demo, creative and so on); give an empty string for a field the person said to leave blank. copyFrom copies that published line's set-up, buy type and rate, never its budget; setup fields win over copied ones. When a channel had more than one usual line, ask which (or whether to copy all). The campaign dates widen on the same card when lines run past them. Amounts are dollars exactly as the person gave them. Budgets exclude fees unless the person says they include fees (then includesFees true); don't ask. Never work out fees, media or deliverables, and never invent a rate.",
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
              amount: { type: "number", description: "Dollars. set_month_budget: the month's new budget. move_budget: the amount moved. add_line: the budget each month, when it's the same every month." },
              startMonth: { ...MONTH, description: "add_line: first month, YYYY-MM (with endMonth and amount)." },
              endMonth: { ...MONTH, description: "add_line: last month, YYYY-MM." },
              months: {
                type: "array",
                maxItems: 24,
                description: "add_line: the budget for each month, when it changes month to month. Use instead of startMonth, endMonth and amount.",
                items: {
                  type: "object",
                  properties: { month: MONTH, amount: { type: "number", description: "Dollars for that month." } },
                  required: ["month", "amount"],
                  additionalProperties: false,
                },
              },
              includesFees: { type: "boolean", description: "add_line: true only when the person said the budget includes fees ('inc fees'). Leave out otherwise." },
              setup: {
                type: "object",
                description: "add_line: the line's set-up in the person's words. Only the fields the line's channel has (setupFields).",
                properties: Object.fromEntries(
                  (["platform", "publisher", "site", "placement", "size", "bid_strategy", "creative_targeting", "targeting_attribute", "market", "buying_demo", "creative"] as const).map((k) => [k, { type: "string", description: PLAN_SETUP_LABELS[k] }]),
                ),
                additionalProperties: false,
              },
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
          setupFields: Object.fromEntries(PLAN_EDIT_CHANNEL_KEYS.map((ch) => [ch, fieldsOf(ch)])),
          lines: lines.map((l) => ({
            channel: l.channel,
            line: l.n,
            name: `${PLAN_EDIT_CHANNELS[l.channel].label} line ${l.n}${l.label ? ` (${l.label})` : ""}`,
            buyType: l.buyType,
            bursts: l.bursts.map((b) => `${b.start} to ${b.end}: ${formatPlanEditCents(b.cents)}`),
          })),
          note: "Now call again with every op for the instruction. If it could mean more than one line or channel, ask the person which. For each new line, check its channel's setupFields: any the instruction and the usual set-up don't give, ask about once (see the plan changes rules) before the card.",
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

    let platformNotes: string[]
    try {
      platformNotes = await matchPlatforms(ops)
    } catch {
      return { content: "I couldn't read the platform list just now. Try again shortly.", isError: true }
    }
    let copied: Awaited<ReturnType<typeof resolveCopies>>
    try {
      copied = await resolveCopies(ops, clientName)
    } catch {
      return { content: "I couldn't read the client's earlier plan just now. Try again shortly.", isError: true }
    }
    const result = applyPlanEditOps(lines, copied.ops, invoiced, context.planCampaign ?? null)
    const { changes, campaign } = result
    const refusals = [...copied.refusals, ...platformNotes, ...result.refusals]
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
