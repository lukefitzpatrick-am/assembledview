import { notFound, redirect } from "next/navigation"

import { DataQualityClient } from "@/components/dataQuality/DataQualityClient"
import { auth0 } from "@/lib/auth0"
import { getOpsEmailRecipients } from "@/lib/email/sendHtmlEmail"
import { isFeatureOn } from "@/lib/features/server"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"

export const metadata = pageMetadata("/data-quality/queue")

/**
 * S17: the Data quality queue. Staff only (admin); clients never see it.
 * Switch `data_quality_queue` off: not found; `data_quality_plan_list` off
 * (the default, Q521): Sources. The ops email list (Luke by
 * default) opens on every owner's overdue items; everyone else on their own.
 */
export default async function DataQualityPage() {
  const session = await auth0.getSession()
  if (!session?.user) redirect("/auth/login?returnTo=/data-quality/queue")
  if (!getUserRoles(session.user).includes("admin")) redirect("/unauthorized")
  if (!(await isFeatureOn("data_quality_queue"))) notFound()
  // Q521 (Luke 15 Dec): the plan problems list is hidden for now; old links land on Sources.
  if (!(await isFeatureOn("data_quality_plan_list"))) redirect("/data-quality/sources")

  const viewerEmail = typeof session.user.email === "string" ? session.user.email.trim().toLowerCase() : ""
  const overview = getOpsEmailRecipients().some((e) => e.trim().toLowerCase() === viewerEmail)
  return <DataQualityClient viewerEmail={viewerEmail} overviewByDefault={overview} />
}
