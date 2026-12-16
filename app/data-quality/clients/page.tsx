import { redirect } from "next/navigation"

import { ConnectedClientsClient } from "@/components/dataQuality/ConnectedClientsClient"
import { auth0 } from "@/lib/auth0"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"

export const metadata = pageMetadata("/data-quality/clients")

/** Data quality > Connected clients (Luke 16 Dec): who is coming through each source. Any admin, never a client, as Sources. */
export default async function DataQualityClientsPage() {
  const session = await auth0.getSession()
  if (!session?.user) redirect("/auth/login?returnTo=/data-quality/clients")
  const roles = getUserRoles(session.user)
  if (!roles.includes("admin") || roles.includes("client")) redirect("/unauthorized")
  return <ConnectedClientsClient />
}
