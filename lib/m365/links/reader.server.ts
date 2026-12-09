/**
 * The phase 0 Graph reader on the "AssembledView Provisioning" Entra app.
 * Separate from the AssembledView app AVA reads with (M365_CLIENT_*) and the
 * partner-ingest app (PARTNER_INGEST_*). Same tenant (M365_TENANT_ID).
 */
import "server-only"

import { SHAREPOINT_HOST } from "@/lib/config/endpoints"
import { createFetchGraphTransport } from "@/lib/m365/graphTransport"
import { createGraphReader, type GraphReader } from "@/lib/m365/links/graph"
import { createPartnerGraphToken } from "@/lib/partner-ingest/graphToken"

let token: (() => Promise<string>) | null = null

/** Null when the provisioning app is not set up in this environment. */
export function provisioningGraphReader(): GraphReader | null {
  const tenantId = process.env.M365_TENANT_ID?.trim()
  const clientId = process.env.M365_PROVISIONING_CLIENT_ID?.trim()
  const clientSecret = process.env.M365_PROVISIONING_CLIENT_SECRET?.trim()
  if (!tenantId || !clientId || !clientSecret) return null
  const transport = createFetchGraphTransport()
  token ??= createPartnerGraphToken({ credentials: { tenantId, clientId, clientSecret }, transport })
  return createGraphReader({ transport, token, sharepointHost: SHAREPOINT_HOST })
}
