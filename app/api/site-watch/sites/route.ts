import { NextResponse, type NextRequest } from "next/server"

import { getDb } from "@/db"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import { addSite } from "@/lib/siteWatch/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MESSAGES = {
  bad_url: "Enter a full web address starting with https://",
  no_client: "Pick a client.",
  duplicate: "Roz already tracks that address.",
} as const

/** POST { clientId, url }: Roz tracks one more site for a client (Q415). Admins only. */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("site_watch"))) return NextResponse.json({ error: "feature_off" }, { status: 409 })
  const body = (await request.json().catch(() => null)) as { clientId?: unknown; url?: unknown } | null
  const clientId = Number(body?.clientId)
  const url = typeof body?.url === "string" ? body.url.trim().slice(0, 500) : ""
  if (!Number.isSafeInteger(clientId) || clientId <= 0 || !url) {
    return NextResponse.json({ error: "bad_request", message: "Pick a client and enter a web address." }, { status: 400 })
  }
  const result = await addSite(getDb(), clientId, url)
  if ("error" in result) {
    return NextResponse.json({ error: result.error, message: MESSAGES[result.error] }, { status: result.error === "duplicate" ? 409 : 400 })
  }
  return NextResponse.json(result, { status: 201 })
}

export const POST = withAdminAudit(handlePOST)
