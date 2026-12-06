import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
import { NextRequest, NextResponse } from "next/server"

import {
  generateNamingWorkbookFromPostedPlan,
  parseNamingGenerateBody,
} from "@/lib/naming/generateFromPostedPlan"
import { requireRole } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120

/**
 * Generate naming conventions .xlsx from posted (possibly unsaved) plan state.
 * Auth outside any cache. Does not persist.
 * Publishers + container best-practice are fetched server-side (body override optional).
 */
async function handlePOST(request: NextRequest) {
  // Auth gate — keep outside any cache / long work.
  const gate = await requireRole(request, ["admin"])
  if ("response" in gate) return gate.response

  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  let body
  try {
    body = parseNamingGenerateBody(raw)
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid body" },
      { status: 400 },
    )
  }

  try {
    const { buffer, fileName, tokenPath } =
      await generateNamingWorkbookFromPostedPlan(body)

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ...FILE_RESPONSE_HEADERS,
        "Content-Disposition": contentDisposition("attachment", fileName),
        "Cache-Control": "no-store",
        "X-Naming-Tokens": tokenPath,
      },
    })
  } catch (err) {
    console.error("[naming/generate]", err)
    return NextResponse.json(
      {
        error: "Failed to generate naming workbook",
        message: err instanceof Error ? err.message : String(err),
      },
      { status: 500 },
    )
  }
}

export const POST = withAdminAudit(handlePOST)
