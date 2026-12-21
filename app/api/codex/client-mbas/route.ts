import { NextResponse } from "next/server"
import { campaignsForClientFromPlans } from "@/lib/codex/clientMbas"
import { readPlanMasters } from "@/lib/data/readMediaPlans"
import {
  codexFlagGuard,
  requireCodexInternalAccess,
} from "../_shared"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"

/**
 * GET /api/codex/client-mbas?client_id=
 * MBA numbers for the selected client, highest / most recent first.
 */
export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error

  const url = new URL(request.url)
  const clientId = Number(url.searchParams.get("client_id"))
  if (!Number.isFinite(clientId) || clientId < 1) {
    return NextResponse.json({ mba_numbers: [] })
  }

  try {
    const masters = await readPlanMasters()
    const campaigns = campaignsForClientFromPlans(masters, clientId)
    return NextResponse.json({
      mba_numbers: campaigns.map((c) => c.mba_number),
      campaigns,
    })
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Load campaigns", saved: "read" })
  }
}
