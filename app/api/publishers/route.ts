import { NextRequest, NextResponse } from "next/server"
import { getCachedPublishersList } from "@/lib/api/publishersCache"
import {
  createPublisherPostgresFirst,
  PublisherIdentityConflictError,
} from "@/lib/data/writePublishers"
import { requireRole } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"
import { publisherMissingFields } from "@/lib/publisher/publisherSaveRefusal"
import { PUBLISHER_FIELD_LABELS } from "@/lib/validations/publisher"

/** Session-auth only (middleware) — reference data for create/edit surfaces. */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url)
    // Naming export may need best-practice blobs: ?full=1
    const full = url.searchParams.get("full") === "1"
    const { data, stale } = await getCachedPublishersList({ light: !full })
    const headers: Record<string, string> = {}
    if (stale) headers["x-warning"] = "served-stale-after-upstream-failure"
    return NextResponse.json(data, { headers })
  } catch (error) {
    console.error("Failed to fetch publishers:", error)
    return NextResponse.json({ error: "Failed to fetch publishers" }, { status: 500 })
  }
}

async function handlePOST(req: NextRequest) {
  // SEC-G / SEC-10: writes are staff-only; GET stays session-auth (reference data).
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  try {
    const body = (await req.json()) as Record<string, unknown>
    const { row } = await createPublisherPostgresFirst(body)
    return NextResponse.json(row, { status: 201 })
  } catch (error) {
    if (error instanceof PublisherIdentityConflictError) {
      return NextResponse.json(
        { error: error.message, code: "PUBLISHER_IDENTITY_CONFLICT", fieldErrors: error.fieldErrors },
        { status: 409 }
      )
    }
    const missing = publisherMissingFields(error)
    if (missing) return NextResponse.json(missing, { status: 400 })
    // Q858-869: plain words with the field named; never the database's own text.
    return apiErrorResponse(req, error, { action: "Create publisher", labels: PUBLISHER_FIELD_LABELS, user: gate.session?.user })
  }
}

export const POST = withAdminAudit(handlePOST)
