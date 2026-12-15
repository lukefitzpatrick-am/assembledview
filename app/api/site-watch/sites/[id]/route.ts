import { NextResponse, type NextRequest } from "next/server"

import { getDb, schema } from "@/db"
import { eq } from "drizzle-orm"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"
import { keyUrlsFor, updateSite, type SitePatch } from "@/lib/siteWatch/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * PATCH { enabled?, keyUrls?, pageLimit?, watchText?, watchVisual? }: what
 * Roz tracks on a site, from the next scan (Q415, Luke 15 Dec). Switched
 * off, its history stays. Key pages are addresses or paths on the site's
 * own host, at most 20; the page limit is 1 to 500. Admins only.
 */
async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("site_watch"))) return NextResponse.json({ error: "feature_off" }, { status: 409 })
  const id = Number((await params).id)
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!Number.isSafeInteger(id) || id <= 0 || !b) return NextResponse.json({ error: "bad_request" }, { status: 400 })

  const patch: SitePatch = {}
  for (const k of ["enabled", "watchText", "watchVisual"] as const) {
    if (k in b) {
      if (typeof b[k] !== "boolean") return NextResponse.json({ error: "bad_request" }, { status: 400 })
      patch[k] = b[k] as boolean
    }
  }
  if ("pageLimit" in b) {
    const n = Number(b.pageLimit)
    if (!Number.isInteger(n) || n < 1 || n > 500) {
      return NextResponse.json({ error: "bad_request", message: "Pages to check must be 1 to 500." }, { status: 400 })
    }
    patch.pageLimit = n
  }
  if ("keyUrls" in b) {
    const [site] = await getDb().select({ baseUrl: schema.siteWatchSites.baseUrl }).from(schema.siteWatchSites).where(eq(schema.siteWatchSites.id, id))
    if (!site) return NextResponse.json({ error: "not_found" }, { status: 404 })
    const list = Array.isArray(b.keyUrls) && b.keyUrls.every((x) => typeof x === "string") ? keyUrlsFor(site.baseUrl, b.keyUrls as string[]) : null
    if (!list) {
      return NextResponse.json(
        { error: "bad_request", message: "Key pages must be addresses or paths on this site, at most 20." },
        { status: 400 },
      )
    }
    patch.keyUrls = list
  }
  if (!Object.keys(patch).length) return NextResponse.json({ error: "bad_request" }, { status: 400 })
  if (!(await updateSite(getDb(), id, patch))) return NextResponse.json({ error: "not_found" }, { status: 404 })
  return NextResponse.json({ id, ...patch })
}

export const PATCH = withAdminAudit(handlePATCH)
