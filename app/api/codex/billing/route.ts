import { NextResponse } from "next/server"
import { readMbaInvoiced } from "@/lib/finance/mbaInvoiced.server"
import { isFeatureOn } from "@/lib/features/server"
import { codexFlagGuard, jsonError, requireCodexInternalAccess } from "../_shared"

export const runtime = "nodejs"

/**
 * GET /api/codex/billing?mba= (work view billing figure, switch
 * codex_work_views): sent invoices so far against the published plan's
 * billing total, with the amount above plan. Admins only, even when other
 * roles reach Codex. 404 for an unknown MBA.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag
  if (!(await isFeatureOn("codex_work_views"))) return jsonError(404, "not_found")
  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error
  if (!auth.roles.includes("admin")) return jsonError(403, "forbidden", "Billing figures are for admins.")
  const mba = (new URL(request.url).searchParams.get("mba") ?? "").trim()
  if (!mba || mba.length > 64) return jsonError(400, "invalid_mba", "Give an MBA number.")
  try {
    const result = await readMbaInvoiced(mba, { attributeByClientMonth: await isFeatureOn("billed_xero_by_client_month") })
    if (!result) return jsonError(404, "not_found", "That MBA was not found.")
    return NextResponse.json(result)
  } catch (error) {
    console.error("Codex billing read failed:", error)
    return jsonError(500, "billing_failed", "The billing figure could not load. Try again.")
  }
}
