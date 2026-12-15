/**
 * get_my_priorities (switch `ava_helpers`): one read-only "what should I do
 * today" for the signed-in person. It runs the other helpers with their own
 * checks: my data quality items, pacing attention, month end. Plus the
 * person's open Codex tasks due within 7 days through Codex's read module
 * `listMyOpenTasksDue` (C-200), staff only; a title goes in only when Codex
 * marks it safe (internal meeting text never reaches AVA, F9).
 */
import { listMyOpenTasksDue } from "@/lib/codex/myOpenTasks"
import { userHasCodexShadowAccess } from "@/lib/codex/shadowRoles"
import { addDaysISO } from "@/lib/dates/civil"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"

import type { AvaEvidence } from "./evidence"
import { getMonthEndStatusTool } from "./getMonthEndStatus"
import { getMyDataQualityItemsTool } from "./getMyDataQualityItems"
import { getPacingAttentionTool } from "./getPacingAttention"
import { jsonContent } from "./helpers"
import type AvaTool from "./types"
import type { AvaToolContext, AvaToolResult } from "./types"

const TOP = 5

type Part = { evidence?: AvaEvidence[]; [key: string]: unknown }
type PartResult = { ok: true; data: Part } | { ok: false; unavailable: string }

async function runPart(tool: AvaTool, input: Record<string, unknown>, context: AvaToolContext): Promise<PartResult> {
  const result = await tool.execute(input, context)
  if (result.isError) return { ok: false, unavailable: result.content }
  return { ok: true, data: JSON.parse(result.content) as Part }
}

export type MyOpenTask = NonNullable<Awaited<ReturnType<typeof listMyOpenTasksDue>>>[number]

/** Overdue first, then soonest due (Codex's order); a title only when safe. */
export function shapePriorityTasks(tasks: readonly MyOpenTask[], today: string) {
  const rows = tasks.map((t) => ({
    id: t.id,
    ...(t.title_safe ? { title: t.title } : {}),
    status: t.status,
    due: t.due_on,
    plan: t.mba_number,
    overdue: t.due_on < today,
    href: `/tasks/${t.id}`,
  }))
  const evidence: AvaEvidence[] = [
    { label: "My open tasks due within 7 days", value: rows.length, source: "listMyOpenTasksDue (Codex)", asAt: today, href: "/tasks" },
    { label: "Of those, overdue", value: rows.filter((r) => r.overdue).length, source: "listMyOpenTasksDue (Codex)", asAt: today, href: "/tasks" },
  ]
  return { dueWithin7Days: rows.length, tasks: rows, evidence }
}

async function myTasks(context: AvaToolContext): Promise<PartResult> {
  // Codex data outside Tasks is for Codex staff roles only; a client never reaches it.
  if (!userHasCodexShadowAccess(context.roles)) return { ok: false, unavailable: "Tasks are for staff only." }
  const me = context.userEmail?.trim().toLowerCase()
  if (!me) return { ok: false, unavailable: "I can't tell who you are, so I can't read your tasks." }
  const today = getMelbourneTodayISO() // Melbourne and Sydney share a calendar date.
  const tasks = await listMyOpenTasksDue(me, addDaysISO(today, 7))
  if (tasks === null) return { ok: false, unavailable: "Tasks are turned off (Admin > Features)." }
  return { ok: true, data: shapePriorityTasks(tasks, today) }
}

/** Keeps each part short: the top few of each list, and every evidence line. */
function trim(part: PartResult, lists: string[]): unknown {
  if (!part.ok) return { unavailable: part.unavailable }
  const out: Record<string, unknown> = { ...part.data }
  for (const key of lists) if (Array.isArray(out[key])) out[key] = (out[key] as unknown[]).slice(0, TOP)
  return out
}

export const getMyPrioritiesTool: AvaTool = {
  definition: {
    name: "get_my_priorities",
    description:
      "The signed-in person's priorities today, read only: their open tasks due within 7 days (overdue first, with links), their open Data quality items, pacing lines behind or over-pacing, and invoices held at month end. Use for \"what should I do today\", \"my priorities\", \"what's on my plate\". Each part says if it is unavailable.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  execute: (_input, context) => readMyPriorities(context, { pacing: true }),
}

/**
 * The read behind get_my_priorities, also used by the dashboard's My day
 * (`/api/ava/my-priorities`), which shows no pacing and so skips that part.
 */
export async function readMyPriorities(context: AvaToolContext, opts: { pacing: boolean }): Promise<AvaToolResult> {
  if (!context.roles.includes("admin")) return { content: "Priorities are for staff only.", isError: true }
  const safe = (p: Promise<PartResult>) =>
    p.catch((err): PartResult => ({ ok: false, unavailable: err instanceof Error ? err.message : String(err) }))
  // Q521: with the plan problems list hidden, priorities leave data quality out rather than say "turned off".
  const dataQualityOn = await isFeatureOn("data_quality_plan_list").catch(() => false)
  const [tasks, dataQuality, pacing, monthEnd] = await Promise.all([
    safe(myTasks(context)),
    dataQualityOn ? safe(runPart(getMyDataQualityItemsTool, { owner: "me" }, context)) : Promise.resolve<PartResult | null>(null),
    opts.pacing
      ? safe(runPart(getPacingAttentionTool, { limit: TOP }, context))
      : Promise.resolve<PartResult>({ ok: false, unavailable: "Not read here." }),
    safe(runPart(getMonthEndStatusTool, {}, context)),
  ])
  const evidence = [tasks, dataQuality, pacing, monthEnd].flatMap((p) => (p?.ok ? (p.data.evidence ?? []) : []))
  return {
    content: jsonContent({
      tasks: trim(tasks, ["tasks"]),
      ...(dataQuality ? { dataQuality: trim(dataQuality, ["items"]) } : {}),
      // Not per person: pacing covers the clients this person can see (or the page's client), month end the whole agency.
      pacingForYourClients: trim(pacing, ["behind", "overPacing"]),
      monthEndThisMonthAllClients: trim(monthEnd, ["held", "alreadyInXero"]),
      evidence,
    }),
  }
}
