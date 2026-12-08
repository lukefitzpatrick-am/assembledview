import { NextResponse } from "next/server"
import { sql } from "drizzle-orm"
import { db, schema } from "@/db"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError, requireCodexInternalAccess } from "../_shared"

export const runtime = "nodejs"

const MBA_RE = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,39}$/

/**
 * GET /api/codex/mba-client?mba=golf025: the MBA as the plan spells it and its
 * client id, so Ctrl K "New task" on a plan page can prefill both (the compose
 * link checks an MBA against its client). `{ mba_number: null }` when unknown.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  // Only the palette's capture uses it, and that is behind codex_contained_writes.
  if (!(await isFeatureOn("codex_contained_writes"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  const mba = new URL(request.url).searchParams.get("mba")?.trim() ?? ""
  if (!MBA_RE.test(mba)) return jsonError(400, "invalid_mba", "Give an MBA number.")
  try {
    const { mediaPlanMasters } = schema
    const [row] = await db
      .select({ mba: mediaPlanMasters.mbaNumber, clientId: mediaPlanMasters.clientId, campaign: mediaPlanMasters.campaignName })
      .from(mediaPlanMasters)
      .where(sql`lower(${mediaPlanMasters.mbaNumber}) = ${mba.toLowerCase()}`)
      .limit(1)
    if (!row) return NextResponse.json({ mba_number: null, client_id: null, campaign_name: null })
    return NextResponse.json({
      mba_number: row.mba,
      client_id: row.clientId == null ? null : Number(row.clientId),
      campaign_name: row.campaign ?? null,
    })
  } catch (error) {
    console.error("Codex MBA client lookup failed:", error)
    return jsonError(500, "lookup_failed", "Could not look up that MBA.")
  }
}
