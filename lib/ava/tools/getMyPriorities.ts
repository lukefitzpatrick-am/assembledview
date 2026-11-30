/**
 * get_my_priorities (switch `ava_helpers`): one read-only "what should I do
 * today" for the signed-in person. It runs the other helpers with their own
 * checks: my data quality items, pacing attention, month end.
 * shortcut: no Codex tasks yet; C-200 lets code outside Tasks read them only
 * through a lib/codex read module, and none lists a person's tasks. Add them
 * when Codex offers one.
 */
import type { AvaEvidence } from "./evidence"
import { getMonthEndStatusTool } from "./getMonthEndStatus"
import { getMyDataQualityItemsTool } from "./getMyDataQualityItems"
import { getPacingAttentionTool } from "./getPacingAttention"
import { jsonContent } from "./helpers"
import type AvaTool from "./types"
import type { AvaToolContext } from "./types"

const TOP = 5

type Part = { evidence?: AvaEvidence[]; [key: string]: unknown }
type PartResult = { ok: true; data: Part } | { ok: false; unavailable: string }

async function runPart(tool: AvaTool, input: Record<string, unknown>, context: AvaToolContext): Promise<PartResult> {
  const result = await tool.execute(input, context)
  if (result.isError) return { ok: false, unavailable: result.content }
  return { ok: true, data: JSON.parse(result.content) as Part }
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
      "The signed-in person's priorities today, read only: their open Data quality items, pacing lines behind or over-pacing, and invoices held at month end. Use for \"what should I do today\", \"my priorities\", \"what's on my plate\". Each part says if it is unavailable. Tasks are not included yet: point to /tasks.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  async execute(_input, context) {
    if (!context.roles.includes("admin")) return { content: "Priorities are for staff only.", isError: true }
    const safe = (p: Promise<PartResult>) =>
      p.catch((err): PartResult => ({ ok: false, unavailable: err instanceof Error ? err.message : String(err) }))
    const [dataQuality, pacing, monthEnd] = await Promise.all([
      safe(runPart(getMyDataQualityItemsTool, { owner: "me" }, context)),
      safe(runPart(getPacingAttentionTool, { limit: TOP }, context)),
      safe(runPart(getMonthEndStatusTool, {}, context)),
    ])
    const evidence = [dataQuality, pacing, monthEnd].flatMap((p) => (p.ok ? (p.data.evidence ?? []) : []))
    return {
      content: jsonContent({
        tasks: { unavailable: "Not read yet. Your tasks are on /tasks." },
        dataQuality: trim(dataQuality, ["items"]),
        // Not per person: pacing covers the clients this person can see (or the page's client), month end the whole agency.
        pacingForYourClients: trim(pacing, ["behind", "overPacing"]),
        monthEndThisMonthAllClients: trim(monthEnd, ["held", "alreadyInXero"]),
        evidence,
      }),
    }
  },
}
