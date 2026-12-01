import { NextRequest, NextResponse } from "next/server"
import { readFinanceSavedViews } from "@/lib/data/readFinance"
import { insertFinanceSavedView } from "@/lib/data/writeFinance"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const maxDuration = 60

export async function GET(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response

  try {
    const data = await readFinanceSavedViews()
    return NextResponse.json(data)
  } catch (error: any) {
    return NextResponse.json(
      { error: "Failed to fetch saved views", details: error?.message || String(error) },
      { status: 500 }
    )
  }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response

  try {
    const body = (await request.json()) as Record<string, unknown>
    const payload = await insertFinanceSavedView(body)
    return NextResponse.json(payload, { status: 201 })
  } catch (error: any) {
    return NextResponse.json(
      { error: "Failed to save view", details: error?.message || String(error) },
      { status: 500 }
    )
  }
}

export const POST = withAdminAudit(handlePOST)
