import { NextResponse, type NextRequest } from "next/server"

import { gateTrueUpRoute, serviceErrorResponse } from "@/lib/finance/trueUp/routeGate"
import { removeTrueUpInvoiceLink } from "@/lib/finance/trueUp/service"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** DELETE: remove a hand link. */
async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await gateTrueUpRoute(request)
  if ("response" in gate) return gate.response
  try {
    const { id } = await params
    const linkId = Number(id)
    if (!Number.isInteger(linkId) || linkId <= 0) {
      return NextResponse.json({ error: "bad_request", message: "Bad id." }, { status: 400 })
    }
    const out = await removeTrueUpInvoiceLink({ id: linkId })
    if (!out.ok) return serviceErrorResponse(out)
    return NextResponse.json(out)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Change the true-up link", saved: "unknown" })
  }
}

export const DELETE = withAdminAudit(handleDELETE)
