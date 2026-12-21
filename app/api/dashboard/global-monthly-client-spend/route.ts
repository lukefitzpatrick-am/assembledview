import { NextRequest, NextResponse } from "next/server"
import { getCachedGlobalMonthlyClientSpend } from "@/lib/api/dashboard/globalSpendCache"
import { requireRole } from "@/lib/requireRole"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    // AuthZ: book-wide spend is staff-only (admin|manager); client role must not see the whole book.
    const gate = await requireRole(request, ["admin"])
    if ("response" in gate) return gate.response

    // Auth outside unstable_cache (requireRole above).
    const result = await getCachedGlobalMonthlyClientSpend()
    return NextResponse.json(result)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Load global monthly client spend", saved: "read" })
  }
}
