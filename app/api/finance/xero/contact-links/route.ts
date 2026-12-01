import { NextRequest, NextResponse } from "next/server"

import { requireFinanceAdmin } from "@/lib/requireRole"
import { linkXeroContactByHand } from "@/lib/xero/contactLinks"
import { sessionEditorName } from "@/lib/finance/writeFinanceAuditEdits"
import {
  findClientForContactLink,
  loadUnlinkedXeroContacts,
} from "@/lib/xero/unlinkedContacts"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const maxDuration = 60

function parseLinkBody(body: unknown): { xeroContactId: string; clientId: number } | null {
  if (!body || typeof body !== "object") return null
  const raw = body as { xeroContactId?: unknown; clientId?: unknown }
  const xeroContactId = typeof raw.xeroContactId === "string" ? raw.xeroContactId.trim() : ""
  const clientId = typeof raw.clientId === "number" ? raw.clientId : Number.NaN
  if (!xeroContactId || !Number.isInteger(clientId) || clientId <= 0) return null
  return { xeroContactId, clientId }
}

async function handlePOST(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response
  const editor = sessionEditorName(gate)
  if (!editor) return NextResponse.json({ error: "no_editor" }, { status: 403 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 })
  }

  const parsed = parseLinkBody(body)
  if (!parsed) {
    return NextResponse.json(
      { error: "invalid_body", message: "xeroContactId and clientId are required." },
      { status: 400 },
    )
  }

  const clientExists = await findClientForContactLink(parsed.clientId)
  if (!clientExists) {
    return NextResponse.json(
      { error: "not_found", message: "Client not found." },
      { status: 404 },
    )
  }

  await linkXeroContactByHand({ xeroContactKey: parsed.xeroContactId, clientId: parsed.clientId }, editor)

  const { coverage } = await loadUnlinkedXeroContacts()
  return NextResponse.json({ coverage })
}

export const POST = withAdminAudit(handlePOST)
