import { redirect } from "next/navigation"

import { isShellWithoutVersion } from "@/lib/campaignSetup/store.server"
import { isFeatureOn } from "@/lib/features/server"
import { pageMetadata } from "@/lib/nav/routeManifest"

export const metadata = pageMetadata("/mediaplans/mba/[mba_number]/edit")

/**
 * A campaign made by Create campaign that has no plan version yet opens its
 * campaign page instead (phase A, switch campaign_shell_create). Any campaign
 * with a version opens the edit page exactly as before.
 */
export default async function EditMediaPlanLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ mba_number: string }>
}) {
  const { mba_number } = await params
  const mba = decodeURIComponent(mba_number ?? "")
  if (mba && (await isFeatureOn("campaign_shell_create").catch(() => false)) && (await isShellWithoutVersion(mba))) {
    redirect(`/mediaplans/mba/${encodeURIComponent(mba)}`)
  }
  return <>{children}</>
}
