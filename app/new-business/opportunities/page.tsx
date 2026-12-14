import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { listClientOptions, listOpportunities } from "@/lib/newBusiness/store.server"
import { pageMetadata } from "@/lib/nav/routeManifest"

import { newBusinessPageGate } from "../_components/gate"
import { NewOpportunityButton, OpportunitiesView } from "../_components/opportunity-ui"

export const metadata = pageMetadata("/new-business/opportunities")
export const dynamic = "force-dynamic"

export default async function OpportunitiesPage() {
  const gate = await newBusinessPageGate("/new-business/opportunities")
  if ("page" in gate) return gate.page
  const db = getDb()
  const [rows, clients] = await Promise.all([listOpportunities(db), listClientOptions(db)])
  return (
    <PageShell>
      <PageHeader title="Opportunities" lede="Lead, RFP and Pitch, then Won or Lost. Move a card with its stage list." actions={<NewOpportunityButton clients={clients} me={gate.me} />} />
      <OpportunitiesView rows={rows} me={gate.me} />
    </PageShell>
  )
}
