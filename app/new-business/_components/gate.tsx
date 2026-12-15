import { redirect } from "next/navigation"

import { PageShell } from "@/components/layout/PageShell"
import { EmptyState } from "@/components/ui/states"
import { auth0 } from "@/lib/auth0"
import { normaliseEmail } from "@/lib/email/address"
import { getUserRoles } from "@/lib/rbac"

/** New business pages: admins only. Switch off: says so (the sidebar hides the links then anyway). */
export async function newBusinessPageGate(returnTo: string): Promise<{ me: string } | { page: React.ReactElement }> {
  const session = await auth0.getSession()
  if (!session?.user) redirect(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`)
  if (!getUserRoles(session.user).includes("admin")) redirect("/unauthorized")
  return { me: normaliseEmail(session.user.email) ?? "" }
}
