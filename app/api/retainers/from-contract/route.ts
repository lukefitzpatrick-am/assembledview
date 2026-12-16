import { NextRequest, NextResponse } from "next/server"

import { safeErrorMessage } from "@/lib/db/pgError"
import { retainerTermsFromContract } from "@/lib/finance/retainers/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** GET ?clientId= : the retainer terms in the client's newest agreement draft, to fill the form (Q738). Admins only. */
export async function GET(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = Number(request.nextUrl.searchParams.get("clientId"))
  if (!Number.isInteger(clientId) || clientId <= 0) return NextResponse.json({ error: "clientId is needed." }, { status: 400 })
  try {
    return NextResponse.json({ terms: await retainerTermsFromContract(clientId) })
  } catch (err) {
    console.error("[api/retainers/from-contract GET]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}
