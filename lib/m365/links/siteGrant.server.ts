/**
 * Env for the "AssembledView Site Grant" helper app (see siteGrant.ts):
 * M365_SITE_GRANT_CLIENT_ID and M365_SITE_GRANT_CERT_PEM_BASE64 (its own
 * certificate; the tenant is M365_TENANT_ID). Missing env means the helper
 * isn't set up yet: callers fall back to the grant script.
 */
import "server-only"

import { getDb } from "@/db"
import { m365ProvisioningLog } from "@/db/schema"
import { MS_GRAPH_BASE_URL, SHAREPOINT_HOST } from "@/lib/config/endpoints"
import { createFetchGraphTransport } from "@/lib/m365/graphTransport"
import { createCertGraphToken } from "@/lib/m365/links/certToken"
import { grantSiteWriteWith, type SiteGrantOutcome } from "@/lib/m365/links/siteGrant"

const ENV = ["M365_TENANT_ID", "M365_PROVISIONING_CLIENT_ID", "M365_SITE_GRANT_CLIENT_ID", "M365_SITE_GRANT_CERT_PEM_BASE64"] as const

export const siteGrantReady = () => ENV.every((n) => process.env[n]?.trim())

async function log(code: string, actor: string, outcome: "success" | "failure", detail: string) {
  try {
    await getDb().insert(m365ProvisioningLog).values({ entityType: "client", entityId: code, action: "site_write_granted", actor, outcome, error: detail.slice(0, 1000) })
  } catch (err) {
    console.error("[m365 site grant] log write failed", err)
  }
}

/** The plain words when AV can't write to a client site and couldn't fix it itself. `justGranted`: it did, Microsoft hasn't caught up. */
export function noSiteAccessText(sitePath: string, justGranted = false): string {
  if (justGranted) return `AssembledView has just been given write access to this client's SharePoint site (${sitePath}). Microsoft can take a minute to apply it: press the button again shortly.`
  return `AssembledView can't write to this client's SharePoint site (${sitePath}) yet. Luke runs the site grant script once (C:\\Projects\\av-provisioning-cert\\grant-provisioning-sharepoint-write.ps1 -Apply), then press the button again.`
}

/**
 * Gives the provisioning app write on one client site. Null when the helper
 * isn't set up; an Error's message when Microsoft refused. Never throws.
 */
export async function grantSiteWrite(sitePath: string, code: string, actor: string): Promise<SiteGrantOutcome | Error | null> {
  if (!siteGrantReady()) return null
  const transport = createFetchGraphTransport()
  try {
    const out = await grantSiteWriteWith(
      {
        transport,
        token: createCertGraphToken({
          credentials: {
            tenantId: process.env.M365_TENANT_ID!.trim(),
            clientId: process.env.M365_SITE_GRANT_CLIENT_ID!.trim(),
            pemBase64: process.env.M365_SITE_GRANT_CERT_PEM_BASE64!.trim(),
          },
          transport,
        }),
        graphBase: MS_GRAPH_BASE_URL,
        sharepointHost: SHAREPOINT_HOST,
        appId: process.env.M365_PROVISIONING_CLIENT_ID!.trim(),
      },
      sitePath,
    )
    await log(code, actor, "success", `${sitePath}: ${out}`)
    return out
  } catch (err) {
    const e = err instanceof Error ? err : new Error("The site grant failed.")
    await log(code, actor, "failure", `${sitePath}: ${e.message}`)
    return e
  }
}
