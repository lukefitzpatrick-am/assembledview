import { Suspense } from "react"
import { PublishersPageClient } from "./PublishersPageClient"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { auth0 } from "@/lib/auth0"
import { hasRole } from "@/lib/rbac"
import { getCachedPublishersList } from "@/lib/api/publishersCache"
import { loadCommercialPublishedVersions } from "@/lib/api/dashboard/publisher"
import { publisherTotalsFromVersions, type PublisherListTotals } from "@/lib/api/dashboard/publisherTotals"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import type { Publisher } from "@/lib/types/publisher"

export const metadata = pageMetadata("/publishers")
export const dynamic = "force-dynamic"

/** Money columns (Q637), staff only. A failed read shows dashes, never a broken list. */
async function loadTotals(): Promise<Record<number, PublisherListTotals> | null> {
  const session = await auth0.getSession()
  if (!session?.user || !hasRole(session.user, ["admin"])) return null
  try {
    const [{ data }, chosen] = await Promise.all([getCachedPublishersList(), loadCommercialPublishedVersions()])
    const now = new Date()
    return Object.fromEntries(publisherTotalsFromVersions(data as Publisher[], chosen, now, getMelbourneTodayISO(now)))
  } catch (err) {
    console.error("[publishers] FY totals read failed", err)
    return null
  }
}

export default async function PublishersPage() {
  const totals = await loadTotals()
  return (
    <Suspense
      fallback={
        <div className="flex items-center gap-3 px-6 py-12">
          <div className="relative h-5 w-5">
            <div className="absolute inset-0 rounded-full border-2 border-muted" />
            <div className="absolute inset-0 rounded-full border-2 border-t-primary animate-spin" />
          </div>
          <span className="text-sm text-muted-foreground">Loading publishers…</span>
        </div>
      }
    >
      <PublishersPageClient totals={totals} />
    </Suspense>
  )
}
