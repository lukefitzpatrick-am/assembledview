/**
 * Campaign path phase D (Q317, Q333): AVA drafts the response skeleton and AV
 * saves it as a new PowerPoint in the campaign's 05. Campaign Presentations.
 * Reads the files in 04 and 01 (capped), the published plan's lines (no money
 * maths: channel, publisher and buy type only, plus the master's budget) and
 * the client's brain notes. Writes one new file; never overwrites, renames,
 * moves or deletes anything in Microsoft 365. Every save is logged.
 */
import "server-only"

import { asc, eq, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { lineItems, m365ProvisioningLog, mediaPlanMasters } from "@/db/schema"
import { getAnthropicClient } from "@/lib/ava/anthropic"
import { completeClaudeMessage } from "@/lib/ava/modelConfig"
import { fileText, noTextNote } from "@/lib/ava/tools/searchClientFiles"
import { emlText } from "@/lib/campaignSetup/avaPrefill"
import { numberedFolder } from "@/lib/campaignPath/responses"
import { filesIn04, graphFail, openCampaignFolder } from "@/lib/campaignPath/responses.server"
import {
  BRAIN_SOURCE,
  buildSkeletonPrompt,
  EMIT_SKELETON_TOOL,
  parseSkeleton,
  PLAN_SOURCE,
  skeletonFileName,
  skeletonSlides,
} from "@/lib/campaignPath/skeleton"
import { buildSkeletonDeck } from "@/lib/campaignPath/skeletonDeck.server"
import { fetchClientBrainForAdCopy } from "@/lib/creative/adCopy/fetchClientBrain"
import { formatAUD } from "@/lib/format/money"

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

/** Read caps, so one campaign can't run up the cost or the time. */
export const SKELETON_MAX_FILES = 15
const FILE_MAX_BYTES = 10 * 1024 * 1024
const FILE_TEXT_CAP = 15_000
const TOTAL_TEXT_CAP = 120_000
const READABLE = ["pdf", "docx", "pptx", "xlsx", "csv", "txt", "md", "eml"]

export type SkeletonOutcome = { ok: true; name: string; webUrl: string; read: string[]; notRead: string[] } | Fail

async function log(mba: string, actor: string, outcome: "success" | "failure", error: string) {
  try {
    await getDb().insert(m365ProvisioningLog).values({ entityType: "campaign", entityId: mba, action: "response_skeleton_saved", actor, outcome, error })
  } catch (err) {
    console.error("[response skeleton] log write failed", err)
  }
}

/** The published plan, as AVA needs it: name, dates, budget and its lines (no amounts per line). */
async function planText(mbaInput: string): Promise<{ mba: string; clientName: string; campaignName: string; text: string | null } | null> {
  const db = getDb()
  const [m] = await db
    .select({
      mba: mediaPlanMasters.mbaNumber,
      client: mediaPlanMasters.mpClientName,
      name: mediaPlanMasters.campaignName,
      start: mediaPlanMasters.campaignStartDate,
      end: mediaPlanMasters.campaignEndDate,
      budgetCents: mediaPlanMasters.campaignBudgetCents,
      published: mediaPlanMasters.publishedVersionId,
    })
    .from(mediaPlanMasters)
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${mbaInput.trim()})`)
    .limit(1)
  if (!m) return null
  const head = [`Campaign: ${m.name ?? m.mba}`, `Dates: ${m.start ?? "not set"} to ${m.end ?? "not set"}`, `Budget: ${m.budgetCents == null ? "not set" : formatAUD(m.budgetCents / 100)} (ex GST)`]
  let lines: string[] = []
  if (m.published != null) {
    const rows = await db
      .select({ channel: lineItems.channel, publisher: lineItems.publisher, platform: lineItems.platform, buyType: lineItems.buyType, market: lineItems.market })
      .from(lineItems)
      .where(eq(lineItems.versionId, m.published))
      .orderBy(asc(lineItems.channel), asc(lineItems.position))
      .limit(200)
    lines = rows.map((r) => `- ${[r.channel, r.publisher, r.platform, r.buyType, r.market].filter(Boolean).join(" · ")}`)
  }
  return {
    mba: m.mba,
    clientName: (m.client ?? "").trim(),
    campaignName: (m.name ?? "").trim() || m.mba,
    text: m.published == null ? `${head.join("\n")}\nNo plan version yet.` : `${head.join("\n")}\nPlan lines:\n${lines.join("\n") || "none"}`,
  }
}

export async function draftResponseSkeleton(mbaInput: string, actor: string, today: string): Promise<SkeletonOutcome> {
  const plan = await planText(mbaInput)
  if (!plan) return fail(404, "Campaign not found.")
  const mba = plan.mba
  try {
    const folder = await openCampaignFolder(mba)
    if (!folder.ok) return folder
    const f05 = numberedFolder(folder.children, 5)
    if (!f05) return fail(409, "This campaign's folder has no 05 folder. Use Add missing folders on the campaign first.")
    const f01 = numberedFolder(folder.children, 1)
    const briefs = f01 ? (await folder.writer.listChildren(folder.siteId, f01.id)).filter((c) => !c.isFolder) : []
    const responses = (await filesIn04(folder)).files

    // Briefs first, then responses; each file read as text within the caps.
    const candidates = [...briefs.map((b) => ({ id: b.id, name: b.name, size: b.size, where: "01. Brief" })), ...responses.map((r) => ({ id: r.id, name: r.name, size: r.size, where: r.partner ? `04, ${r.partner}` : "04" }))]
    const read: string[] = []
    const notRead: string[] = []
    const blocks: string[] = []
    let total = 0
    for (const c of candidates) {
      const ext = c.name.toLowerCase().split(".").pop() ?? ""
      if (!READABLE.includes(ext)) notRead.push(`${c.name} (AVA can't read .${ext} files)`)
      else if (c.size > FILE_MAX_BYTES) notRead.push(`${c.name} (over 10 MB)`)
      else if (read.length >= SKELETON_MAX_FILES || total >= TOTAL_TEXT_CAP) notRead.push(`${c.name} (over the ${SKELETON_MAX_FILES} file limit)`)
      else {
        const got = await folder.writer.downloadFile(folder.siteId, c.id, FILE_MAX_BYTES)
        const bytes = Buffer.from(got.bytes)
        const text = (ext === "eml" ? emlText(bytes.toString("utf8")) : await fileText(c.name, bytes).catch(() => null)) ?? ""
        if (!text.trim()) {
          notRead.push(`${c.name} (${noTextNote(c.name)})`)
          continue
        }
        const slice = text.slice(0, Math.min(FILE_TEXT_CAP, TOTAL_TEXT_CAP - total))
        total += slice.length
        read.push(c.name)
        blocks.push(`<file name="${c.name.replace(/"/g, "'")}" folder="${c.where}">\n${slice}\n</file>`)
      }
    }
    if (read.length === 0) return fail(409, "AVA found nothing it can read in 01. Brief or 04. Media Responses. Add the brief or a response first.")

    const brain = plan.clientName ? await fetchClientBrainForAdCopy(plan.clientName).catch(() => null) : null
    const res = await completeClaudeMessage(getAnthropicClient(), "report", {
      system: buildSkeletonPrompt({ clientName: plan.clientName || "the client", campaignName: plan.campaignName, mba, today }),
      tools: [EMIT_SKELETON_TOOL],
      tool_choice: { type: "tool", name: EMIT_SKELETON_TOOL.name },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: blocks.join("\n\n") },
            { type: "text", text: `<plan source="${PLAN_SOURCE}">\n${plan.text}\n</plan>` },
            ...(brain ? [{ type: "text" as const, text: `<client_notes source="${BRAIN_SOURCE}">\n${brain.slice(0, 4_000)}\n</client_notes>` }] : []),
            { type: "text", text: `Return the skeleton with ${EMIT_SKELETON_TOOL.name}. Sources you may name: ${[...read, PLAN_SOURCE, ...(brain ? [BRAIN_SOURCE] : [])].join("; ")}.` },
          ],
        },
      ],
    })
    const use = res.content.find((b) => b.type === "tool_use")
    if (use?.type !== "tool_use") return fail(502, "AVA didn't return a skeleton. Try again.")
    const skeleton = parseSkeleton(use.input, [...read, PLAN_SOURCE, ...(brain ? [BRAIN_SOURCE] : [])])
    const deck = await buildSkeletonDeck(skeletonSlides(skeleton, { clientName: plan.clientName, campaignName: plan.campaignName, mba, today, read, notRead }))
    const saved = await folder.writer.uploadNewFile(folder.siteId, f05.id, skeletonFileName(mba, today), new Uint8Array(deck))
    await log(mba, actor, "success", `${saved.name}; read ${read.length}, not read ${notRead.length}`)
    return { ok: true, name: saved.name, webUrl: saved.webUrl, read, notRead }
  } catch (err) {
    const out = graphFail(err, "AVA could not write the skeleton.")
    await log(mba, actor, "failure", out.error)
    return out
  }
}
