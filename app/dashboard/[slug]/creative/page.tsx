import { notFound, redirect } from "next/navigation"

import {
  ClientCreativePicker,
  type ClientCampaignOption,
} from "@/components/creative/ClientCreativePicker"
import { MediaPlanEditorHero } from "@/components/mediaplans/MediaPlanEditorHero"
import { getClientDashboardData } from "@/lib/api/dashboard/client"
import { auth0 } from "@/lib/auth0"
import { fetchXanoClientRowByUrlSlug } from "@/lib/clients/fetchClientRowByUrlSlug"
import { resolveMetaPageIdForClient } from "@/lib/clients/metaPageIdServer"
import { getPrimaryRole, getUserClientSlugs } from "@/lib/rbac"

interface ClientCreativePageProps {
  params: Promise<{
    slug: string
  }>
}

export default async function ClientCreativePage({ params }: ClientCreativePageProps) {
  const { slug } = await params
  const session = await auth0.getSession()
  const user = session?.user

  if (!user) {
    redirect(`/auth/login?returnTo=/dashboard/${slug}/creative`)
  }

  const role = getPrimaryRole(user)
  const userClientSlugs = getUserClientSlugs(user)

  // Every login has a role; a session with neither is not staff (C-455).

  if (role === null) redirect("/unauthorized")


  if (role === "client") {
    if (userClientSlugs.length === 0) {
      notFound()
    }

    if (!userClientSlugs.includes(slug.toLowerCase())) {
      notFound()
    }
  }

  const [data, clientRow] = await Promise.all([
    getClientDashboardData(slug),
    fetchXanoClientRowByUrlSlug(slug),
  ])

  const campaigns: ClientCampaignOption[] = (() => {
    if (!data) return []
    const seen = new Set<string>()
    const options: ClientCampaignOption[] = []
    for (const campaign of data.allCampaigns) {
      const mbaNumber = String(campaign.mbaNumber ?? "").trim()
      if (!mbaNumber || seen.has(mbaNumber)) continue
      seen.add(mbaNumber)
      options.push({
        mbaNumber,
        campaignName: campaign.campaignName,
        status: campaign.status,
        startDate: campaign.startDate,
        endDate: campaign.endDate,
      })
    }
    return options
  })()

  // Meta page id: the client's meta_page platform account, else legacy clients.idmeta.
  const clientId = Number(clientRow?.id)
  const metaPageId = await resolveMetaPageIdForClient(
    Number.isInteger(clientId) && clientId > 0 ? clientId : null,
    clientRow?.idmeta,
  )

  return (
    <div className="w-full min-h-screen" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="mx-auto w-full max-w-[1920px] space-y-6 px-4 pb-24 pt-0 sm:px-5 md:px-6 xl:px-8 2xl:px-10">
        <MediaPlanEditorHero
          className="mb-2 pt-6 md:pt-8"
          title="Creative"
          detail={
            <p className="text-sm text-muted-foreground">
              Upload and manage creative for your campaigns.
            </p>
          }
        />
        <ClientCreativePicker campaigns={campaigns} metaPageId={metaPageId} />
      </div>
    </div>
  )
}
