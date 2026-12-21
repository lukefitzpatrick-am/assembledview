import { NextRequest, NextResponse } from "next/server"
import { getPublisherByPublisherId } from "@/lib/api/publishers"
import {
  PublisherAmbiguousBusinessIdError,
  PublisherIdentityConflictError,
  updatePublisherPostgresFirst,
} from "@/lib/data/writePublishers"
import { requireRole } from "@/lib/requireRole"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"
import { publisherMissingFields } from "@/lib/publisher/publisherSaveRefusal"
import { PUBLISHER_FIELD_LABELS } from "@/lib/validations/publisher"

/** Session-auth only (middleware) — reference data for create/edit surfaces. */
export async function GET(req: Request, { params }: { params: Promise<{ publisherId: string }> }) {
  try {
    const { publisherId } = await params
    // `?pk=` picks one record by primary key while two publishers still share
    // a publisherid (duplicates banner on /publishers).
    const pk = Number(new URL(req.url).searchParams.get("pk"))
    const publisher = await getPublisherByPublisherId(publisherId, {
      rowId: Number.isInteger(pk) && pk > 0 ? pk : null,
    })
    if (!publisher) {
      return NextResponse.json({ error: "This publisher no longer exists. Refresh the page. Nothing was saved.", code: "not_found" }, { status: 404 })
    }
    return NextResponse.json(publisher)
  } catch (error) {
    console.error("Failed to fetch publisher:", error)
    return NextResponse.json({ error: "Failed to fetch publisher" }, { status: 500 })
  }
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ publisherId: string }> }) {
  // SEC-G / SEC-10: writes are staff-only; GET stays session-auth (reference data).
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  try {
    const { publisherId } = await params
    const body = (await req.json()) as Record<string, unknown>
    // Saves by the body's primary key `id` (never by publisherid alone).
    const result = await updatePublisherPostgresFirst(publisherId, body)
    if ("notFound" in result) {
      return NextResponse.json({ error: "This publisher no longer exists. Refresh the page. Nothing was saved.", code: "not_found" }, { status: 404 })
    }
    return NextResponse.json(result.row)
  } catch (error) {
    if (error instanceof PublisherIdentityConflictError) {
      return NextResponse.json(
        { error: error.message, code: "PUBLISHER_IDENTITY_CONFLICT", fieldErrors: error.fieldErrors },
        { status: 409 }
      )
    }
    if (error instanceof PublisherAmbiguousBusinessIdError) {
      return NextResponse.json(
        { error: error.message, code: "PUBLISHER_ID_AMBIGUOUS", rowIds: error.rowIds },
        { status: 409 }
      )
    }
    const missing = publisherMissingFields(error)
    if (missing) return NextResponse.json(missing, { status: 400 })
    // Q858-869: plain words with the field named; never the database's own text.
    return apiErrorResponse(req, error, { action: "Save publisher", labels: PUBLISHER_FIELD_LABELS, user: gate.session?.user })
  }
}

export const PUT = withAdminAudit(handlePUT)
