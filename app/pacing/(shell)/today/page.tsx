import { Suspense } from "react"
import { auth0 } from "@/lib/auth0"
import { getUserRoles } from "@/lib/rbac"
import { TodayClient } from "./TodayClient"

export default async function PacingTodayPage() {
  const session = await auth0.getSession()
  const isAdmin = session?.user ? getUserRoles(session.user).includes("admin") : false
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <TodayClient isAdmin={isAdmin} />
    </Suspense>
  )
}
