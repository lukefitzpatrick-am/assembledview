import { headers } from "next/headers"

import { auth0 } from "@/lib/auth0"
import { readViewAsMarker, isViewAsEnabled } from "@/lib/auth/viewAs"
import { getUserClientSlugs, getUserRoles, type UserRole } from "@/lib/rbac"
import { publishedWebSearchSlugs } from "@/lib/webReport/visibility"
import ClientRoot from "@/components/ClientRoot"
import { readClientFeatureSnapshot, type ClientFeatureSnapshot } from "@/lib/features/server"
import type { ViewAsClientInfo } from "@/contexts/AuthContext"
import { readNonce } from "@/lib/security/headers"
import { gtmContainerFor } from "@/lib/analytics/gtm"
import { GoogleTagManager } from "@/components/analytics/GoogleTagManager"

/**
 * Resolves tenant slugs and effective roles on the server (`auth0.getSession`,
 * which applies an active client view) so the client shell never re-derives
 * them from raw Auth0 profile claims.
 */
export default async function ServerAuthScope({ children }: { children: React.ReactNode }) {
  // The CSP nonce middleware set for this page (S27). Read first: it makes every
  // page render per request, so a build never prerenders pages against the database.
  const nonce = readNonce(await headers())
  let clientSlugs: string[] = []
  let serverRoles: UserRole[] | null = null
  let viewAs: ViewAsClientInfo | null = null
  try {
    const session = await auth0.getSession()
    clientSlugs = getUserClientSlugs(session?.user)
    serverRoles = getUserRoles(session?.user)
    const marker = readViewAsMarker(session?.user)
    viewAs = marker ? { slug: marker.slug, clientName: marker.clientName, exp: marker.exp } : null
  } catch {
    clientSlugs = []
    serverRoles = null
    viewAs = null
  }
  // A client's Web & search link shows only once their report is saved and published.
  let webSearchSlugs: string[] = []
  try {
    webSearchSlugs = await publishedWebSearchSlugs(clientSlugs)
  } catch {
    webSearchSlugs = []
  }
  // Feature switches for browser code: one cached read per instance per minute.
  let features: ClientFeatureSnapshot | null = null
  try {
    features = await readClientFeatureSnapshot()
  } catch {
    features = null
  }
  // Codex (Tasks) is always on (codex_v2 retired); the nav still shows it to admins only.
  const codexEnabled = true
  const gtmId = gtmContainerFor()
  return (
    <>
      {gtmId ? <GoogleTagManager containerId={gtmId} nonce={nonce} /> : null}
      <ClientRoot
        clientSlugs={clientSlugs}
        webSearchSlugs={webSearchSlugs}
        codexEnabled={codexEnabled}
        serverRoles={serverRoles}
        viewAs={viewAs}
        viewAsEnabled={isViewAsEnabled()}
        features={features}
        nonce={nonce}
      >
        {children}
      </ClientRoot>
    </>
  )
}
