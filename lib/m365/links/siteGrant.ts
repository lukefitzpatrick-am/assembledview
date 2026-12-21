/**
 * Option 2 (Luke, 22 Dec 2026): a second Entra app, "AssembledView Site
 * Grant", holds application Sites.FullControl.All (the only permission
 * Microsoft accepts for creating a site permission). Its one job: give the
 * "AssembledView Provisioning" app write on a client site AV has just made,
 * the same grant grant-provisioning-sharepoint-write.ps1 gives. Only
 * /sites/cli-<code> sites, only that one app, only read -> write; it never
 * removes or lowers a grant. The wiring and env are in siteGrant.server.ts.
 */
import type { GraphTransport } from "@/lib/m365/graphTransport"
import { graphErrorText, GraphReadError } from "@/lib/m365/links/graph"

export type SiteGrantOutcome = "granted" | "upgraded" | "already"

export type SiteGrantDeps = {
  transport: GraphTransport
  token: () => Promise<string>
  graphBase: string
  sharepointHost: string
  /** The app that gets write: M365_PROVISIONING_CLIENT_ID. */
  appId: string
}

/** Client sites only: the helper never touches any other site. */
export const CLIENT_SITE_PATH = /^\/sites\/cli-[a-z0-9]{2,20}$/

/** The client's own site, whatever case its stored address has; null for anything else (a wrongly linked client never grants on another's site). */
export function clientSitePath(sitePath: string | null | undefined, code: string): string | null {
  const want = `/sites/cli-${code.trim().toLowerCase()}`
  return (sitePath ?? "").trim().replace(/\/+$/, "").toLowerCase() === want && CLIENT_SITE_PATH.test(want) ? want : null
}

type Permission = {
  id: string
  roles?: string[]
  grantedToIdentitiesV2?: { application?: { id?: string } }[]
  grantedToIdentities?: { application?: { id?: string } }[]
}

/** Any of these is write or more: never PATCHed (that would lower it). */
const WRITE_ROLES = ["write", "owner", "fullcontrol", "manage"]

export async function grantSiteWriteWith(d: SiteGrantDeps, sitePath: string): Promise<SiteGrantOutcome> {
  if (!CLIENT_SITE_PATH.test(sitePath)) throw new GraphReadError(400, `AV only grants itself access to client sites (/sites/cli-<code>), not ${sitePath}.`)
  const call = async (method: string, path: string, what: string, body?: unknown) => {
    const res = await d.transport({
      method,
      url: `${d.graphBase}${path}`,
      headers: { Authorization: `Bearer ${await d.token()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : null,
    })
    if (res.status < 200 || res.status >= 300) throw new GraphReadError(res.status, graphErrorText(res.status, res.bodyText, what))
    return res.bodyText ? (JSON.parse(res.bodyText) as unknown) : null
  }
  const site = (await call("GET", `/sites/${d.sharepointHost}:${sitePath}?$select=id`, `the site ${sitePath}`)) as { id?: string }
  if (!site?.id) throw new GraphReadError(502, `Microsoft gave no id for ${sitePath}.`)
  const perms = `/sites/${encodeURIComponent(site.id)}/permissions`
  const list = ((await call("GET", perms, `the site's app grants`)) as { value?: Permission[] })?.value ?? []
  // The list can leave roles out (the grant script reads each one again for the same reason).
  const mine: Permission[] = []
  for (const p of list) {
    const ids = [...(p.grantedToIdentitiesV2 ?? []), ...(p.grantedToIdentities ?? [])].map((g) => g.application?.id)
    if (ids.includes(d.appId)) mine.push((await call("GET", `${perms}/${encodeURIComponent(p.id)}`, "the app's grant")) as Permission)
  }
  if (mine.some((p) => (p.roles ?? []).some((r) => WRITE_ROLES.includes(r.toLowerCase())))) return "already"
  if (mine.length) {
    await call("PATCH", `${perms}/${encodeURIComponent(mine[0].id)}`, "upgrading the app's grant to write", { roles: ["write"] })
    return "upgraded"
  }
  await call("POST", perms, "the app's write grant", {
    roles: ["write"],
    grantedToIdentities: [{ application: { id: d.appId, displayName: "AssembledView Provisioning" } }],
  })
  return "granted"
}
