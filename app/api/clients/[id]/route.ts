import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import { updateClientPostgresFirst } from "@/lib/data/writeClients"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { CLIENT_FIELD_LABELS, CLIENT_FIELD_NAMES, clientSaveRefusal } from "@/lib/clients/clientSaveErrors"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

/**
 * D3 / R0: a refused client code or retainer end month is a 400 on its field.
 * Anything else is answered in plain words with the field named (Q858-869).
 */
async function clientSaveFailure(req: NextRequest, error: unknown, user: { email?: unknown } | undefined): Promise<NextResponse> {
  const refusal = clientSaveRefusal(error)
  if (refusal) return NextResponse.json(refusal, { status: 400 })
  return apiErrorResponse(req, error, {
    action: "Save client",
    labels: CLIENT_FIELD_LABELS,
    fieldNames: CLIENT_FIELD_NAMES,
    user,
  })
}

async function handlePUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  try {
    const { id } = await params
    const body = (await req.json()) as Record<string, unknown>
    const result = await updateClientPostgresFirst(id, body, "update")
    if ("notFound" in result) {
      return NextResponse.json({ error: "This client no longer exists. Refresh the page. Nothing was saved.", code: "not_found" }, { status: 404 })
    }
    return NextResponse.json(result.row)
  } catch (error) {
    return clientSaveFailure(req, error, gate.session?.user)
  }
}

async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireRole(req, ["admin"])
  if ("response" in gate) return gate.response
  try {
    const { id } = await params
    const body = (await req.json()) as Record<string, unknown>
    const result = await updateClientPostgresFirst(id, body, "patch")
    if ("notFound" in result) {
      return NextResponse.json({ error: "This client no longer exists. Refresh the page. Nothing was saved.", code: "not_found" }, { status: 404 })
    }
    return NextResponse.json(result.row)
  } catch (error) {
    return clientSaveFailure(req, error, gate.session?.user)
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // SEC-19: admin only, the same gate as PUT and PATCH. The row is the full
    // client record (brain, fees, ad serving rates, is_test_client), so a
    // client user (own id or any other) and a signed-in user with no role get
    // 403. No client page calls this route. See docs/brain/API-DYNAMIC-ROUTE-GATES.md.
    const gate = await requireRole(request, ["admin"])
    if ("response" in gate) {
      const status = gate.response.status === 401 ? 401 : 403
      return NextResponse.json(
        { error: status === 401 ? "unauthorised" : "forbidden" },
        { status }
      )
    }

    const { id } = await params
    const { readClientById } = await import("@/lib/data/readClients")
    const result = await readClientById(id)
    if (result.status >= 400) {
      return NextResponse.json(
        typeof result.body === "object" && result.body
          ? result.body
          : { error: "Failed to fetch client" },
        { status: result.status >= 400 ? result.status : 500 }
      )
    }
    return NextResponse.json(result.body)
  } catch (error) {
    console.error("Failed to fetch client:", error)
    return NextResponse.json(
      { error: "Failed to fetch client" },
      { status: 500 }
    )
  }
}

export const PUT = withAdminAudit(handlePUT)
export const PATCH = withAdminAudit(handlePATCH)
