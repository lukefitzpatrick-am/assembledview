import { Suspense } from "react"
import { auth0 } from "@/lib/auth0"
import { canSeeRelabelNav } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"
import { PortfolioClient } from "./PortfolioClient"

export default async function PacingCampaignsPage() {
  const session = await auth0.getSession()
  // Staff only (admin, never client): My campaigns.
  const isStaff = session?.user ? canSeeRelabelNav(getUserRoles(session.user)) : false
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <PortfolioClient isStaff={isStaff} />
    </Suspense>
  )
}
