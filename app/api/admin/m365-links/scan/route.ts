import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { normaliseEmail } from "@/lib/email/address"
import { GraphReadError } from "@/lib/m365/links/graph"
import { missingProvisioningEnv, provisioningGraphReader } from "@/lib/m365/links/reader.server"
import { scanM365 } from "@/lib/m365/links/scan"
import { insertLinks, listActiveLinks, loadAvKeys, toActive } from "@/lib/m365/links/store.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Phase 0 scan (admins). Reads Microsoft 365 only, then stores links for
 * matches that have none yet. Never changes anything in Microsoft 365 and
 * never replaces a link that exists.
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return NextResponse.json({ error: "Your login has no email." }, { status: 400 })

  const reader = provisioningGraphReader()
  if (!reader) {
    return NextResponse.json(
      { error: `The AssembledView Provisioning app is not set up yet. Missing: ${missingProvisioningEnv().join(", ")}.` },
      { status: 503 },
    )
  }
  try {
    const existing = await listActiveLinks()
    if (existing === null) return NextResponse.json({ error: "Run SQL 0143 first." }, { status: 503 })
    const av = await loadAvKeys()
    const { inserts, report } = await scanM365({ reader, avCodes: av.codes, avMbas: av.mbas, existing: toActive(existing) })
    const stored = await insertLinks(inserts, "matched", actor)
    return NextResponse.json({ ...report, stored })
  } catch (err) {
    if (err instanceof GraphReadError) return NextResponse.json({ error: err.message }, { status: err.status === 429 ? 429 : 502 })
    console.error("[api/admin/m365-links/scan]", err)
    return NextResponse.json({ error: "The scan failed." }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
