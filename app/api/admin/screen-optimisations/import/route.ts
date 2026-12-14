import { NextResponse, type NextRequest } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import { parseOptimisationImport } from "@/lib/screen/optimisations"
import { isMissingTable } from "@/lib/screen/sources.server"
import { importOptimisationDays } from "@/lib/screen/store.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Larger than any real file (5,000 rows), small enough to refuse junk. */
const MAX_BODY_BYTES = 2_000_000

/**
 * POST an optimisations file (wall screen D4): daily counts of changes made
 * by people, per platform and ad account, pulled through the Google Ads and
 * Meta connectors. Admins only. Replaces the same day, platform and account.
 * 409 with the switch off or before migration 0156.
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("wall_screen"))) {
    return NextResponse.json(
      { error: "feature_off", message: "Turn on Wall screen on Admin > Features first (needs migration 0155)." },
      { status: 409 },
    )
  }
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "too_large", message: "That file is too big for an optimisations import." }, { status: 413 })
  }
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return NextResponse.json({ error: "bad_request", message: "That file isn't JSON." }, { status: 400 })
  }
  const parsed = parseOptimisationImport(body, getMelbourneTodayISO())
  if (!parsed.ok) return NextResponse.json({ error: "bad_request", message: parsed.error }, { status: 400 })
  const email = String(gate.session?.user?.email ?? "").trim().toLowerCase() || String(gate.session?.user?.sub ?? "admin")
  try {
    const written = await importOptimisationDays(parsed.rows, email)
    const days = new Set(parsed.rows.map((r) => r.day))
    return NextResponse.json({ written, days: days.size })
  } catch (err) {
    if (isMissingTable(err)) {
      return NextResponse.json(
        { error: "migration_missing", message: "Run migration 0156 (screen_optimisation_days) first." },
        { status: 409 },
      )
    }
    throw err
  }
}

export const POST = withAdminAudit(handlePOST)
