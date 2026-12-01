import { NextRequest, NextResponse } from "next/server"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"

async function notImplemented(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  return NextResponse.json(
    { error: "not_implemented", message: "Finance sections API has no endpoints yet." },
    { status: 404 }
  )
}

export async function GET(request: NextRequest) {
  return notImplemented(request)
}

async function handlePOST(request: NextRequest) {
  return notImplemented(request)
}

async function handlePATCH(request: NextRequest) {
  return notImplemented(request)
}

async function handlePUT(request: NextRequest) {
  return notImplemented(request)
}

async function handleDELETE(request: NextRequest) {
  return notImplemented(request)
}

export const POST = withAdminAudit(handlePOST)
export const PATCH = withAdminAudit(handlePATCH)
export const PUT = withAdminAudit(handlePUT)
export const DELETE = withAdminAudit(handleDELETE)
