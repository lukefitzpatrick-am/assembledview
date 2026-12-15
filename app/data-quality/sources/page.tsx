import { notFound, redirect } from "next/navigation"

import { SourcesClient } from "@/components/dataQuality/SourcesClient"
import { auth0 } from "@/lib/auth0"
import { isFeatureOn } from "@/lib/features/server"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"

export const metadata = pageMetadata("/data-quality/sources")

/** Data quality > Sources (Q453 option 5): incoming delivery by source. Any admin (Q465); never a client. */
export default async function DataQualitySourcesPage() {
  const session = await auth0.getSession()
  if (!session?.user) redirect("/auth/login?returnTo=/data-quality/sources")
  const roles = getUserRoles(session.user)
  if (!roles.includes("admin") || roles.includes("client")) redirect("/unauthorized")
  if (!(await isFeatureOn("data_quality_queue"))) notFound()
  return <SourcesClient />
}
