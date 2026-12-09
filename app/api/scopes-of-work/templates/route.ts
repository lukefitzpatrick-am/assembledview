import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import { readScopeTemplates } from "@/lib/data/scopeTemplatesStore"

/** GET /api/scopes-of-work/templates: every type's current template (admin). */
export async function GET(req: NextRequest) {
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  try {
    return NextResponse.json({ templates: await readScopeTemplates() })
  } catch (error) {
    console.error("Failed to read scope templates:", error)
    return NextResponse.json({ error: "Failed to read scope templates" }, { status: 500 })
  }
}
