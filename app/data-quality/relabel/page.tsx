import { redirect } from "next/navigation"

import { DataQualityTabs } from "@/components/dataQuality/DataQualityTabs"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { RelabelsClient, type RelabelsQuery } from "@/components/pacing/relabel/RelabelsClient"
import { auth0 } from "@/lib/auth0"
import { pageMetadata } from "@/lib/nav/routeManifest"
import { getUserRoles } from "@/lib/rbac"

export const metadata = pageMetadata("/data-quality/relabel")

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

/** Relabels, moved from Work into Data quality (Q454). Staff only: admin, and never a client (C-455). */
export default async function DataQualityRelabelPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await auth0.getSession()
  if (!session?.user) redirect("/auth/login?returnTo=/data-quality/relabel")
  const roles = getUserRoles(session.user)
  if (!roles.includes("admin") || roles.includes("client")) redirect("/unauthorized")

  const sp = await searchParams
  const initial: RelabelsQuery = {
    tab: first(sp.tab),
    client: first(sp.client),
    mba: first(sp.mba),
    line: first(sp.line),
    channel: first(sp.channel),
    entity: first(sp.entity),
    id: first(sp.id),
  }
  return (
    <PageShell>
      <PageHeader title="Data quality" lede="Match platform delivery to its published plan line." />
      <DataQualityTabs current="/data-quality/relabel" />
      <RelabelsClient initial={initial} />
    </PageShell>
  )
}
