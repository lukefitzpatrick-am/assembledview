import { redirect } from "next/navigation"
import { auth0 } from "@/lib/auth0"
import { getUserRoles } from "@/lib/rbac"
import { DataIssuesClient } from "./DataIssuesClient"

export default async function PacingDataIssuesPage() {
  const session = await auth0.getSession()
  if (!session?.user) {
    redirect("/auth/login?returnTo=/pacing/data-issues")
  }
  const roles = getUserRoles(session.user)
  // Staff only: admin, and never a client (C-455), like Relabels.
  if (!roles.includes("admin") || roles.includes("client")) {
    redirect("/unauthorized")
  }
  return <DataIssuesClient />
}
