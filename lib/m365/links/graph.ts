/**
 * Read-only Microsoft Graph calls for the phase 0 scan, on the separate
 * "AssembledView Provisioning" Entra app (app-only):
 *   GET /teams                         Team.ReadBasic.All
 *   GET /teams/{id}/channels           Channel.ReadBasic.All
 *   GET /sites/{host}:/sites/cli-{code}   then
 *   GET /sites/{site id}/drive/root/children
 *                                      Sites.Selected, read, granted per site
 * Nothing here writes to Microsoft 365. Every call goes through the injected
 * transport, so tests never reach the network.
 */
import { MS_GRAPH_BASE_URL } from "@/lib/config/endpoints"
import type { GraphTransport } from "@/lib/m365/graphTransport"
import type { GraphChannel, GraphFolder, GraphTeam } from "@/lib/m365/links/match"

export class GraphReadError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export type GraphReader = {
  listTeams(): Promise<GraphTeam[]>
  listChannels(teamId: string): Promise<GraphChannel[]>
  /** Folders at the root of a site's library ("/sites/cli-golf"), and the site's address. */
  listRootFolders(sitePath: string): Promise<{ siteUrl: string; folders: GraphFolder[] }>
}

const PAGE_LIMIT = 20

export function createGraphReader(input: {
  transport: GraphTransport
  token: () => Promise<string>
  sharepointHost: string
  baseUrl?: string
}): GraphReader {
  const base = input.baseUrl ?? MS_GRAPH_BASE_URL

  async function getOne(url: string, what: string): Promise<unknown> {
    const res = await input.transport({ method: "GET", url, headers: { Authorization: `Bearer ${await input.token()}` } })
    if (res.status === 429) throw new GraphReadError(429, `Microsoft is busy. Try again in ${res.headers["retry-after"] ?? "a minute"} seconds.`)
    if (res.status < 200 || res.status >= 300) throw new GraphReadError(res.status, graphErrorText(res.status, res.bodyText, what))
    return JSON.parse(res.bodyText)
  }

  async function getAll<T>(path: string, what: string): Promise<T[]> {
    const out: T[] = []
    let url: string | null = `${base}${path}`
    for (let page = 0; url && page < PAGE_LIMIT; page++) {
      const json = (await getOne(url, what)) as { value?: T[]; "@odata.nextLink"?: string }
      out.push(...(json.value ?? []))
      const next = json["@odata.nextLink"] ?? null
      // The token only ever goes to Graph itself.
      if (next && !next.startsWith(`${base}/`)) throw new GraphReadError(502, "Microsoft sent an unexpected next page address.")
      if (next && page === PAGE_LIMIT - 1) throw new GraphReadError(502, `More than ${PAGE_LIMIT} pages; the scan stopped rather than miss some.`)
      url = next
    }
    return out
  }

  return {
    async listTeams() {
      const rows = await getAll<{ id: string; displayName?: string }>("/teams?$select=id,displayName", "the list of Teams")
      return rows.map((t) => ({ id: t.id, displayName: t.displayName ?? "" }))
    },
    async listChannels(teamId) {
      const rows = await getAll<{ id: string; displayName?: string; webUrl?: string }>(
        `/teams/${encodeURIComponent(teamId)}/channels?$select=id,displayName,webUrl`,
        "its channels",
      )
      return rows.map((c) => ({ id: c.id, displayName: c.displayName ?? "", webUrl: c.webUrl ?? null }))
    },
    async listRootFolders(sitePath) {
      if (!/^\/sites\/[A-Za-z0-9._-]+$/.test(sitePath)) throw new GraphReadError(400, "Not a site address.")
      // Site id first, then its library: the same two steps AVA's file search uses.
      const site = (await getOne(`${base}/sites/${input.sharepointHost}:${sitePath}?$select=id,webUrl`, `the site ${sitePath}`)) as { id?: string; webUrl?: string }
      if (!site.id) throw new GraphReadError(502, `Microsoft gave no id for the site ${sitePath}.`)
      const rows = await getAll<{ id: string; name: string; webUrl: string; folder?: unknown; parentReference?: { driveId?: string } }>(
        `/sites/${encodeURIComponent(site.id)}/drive/root/children?$select=id,name,webUrl,folder,parentReference`,
        `the files library of ${sitePath}`,
      )
      return {
        siteUrl: site.webUrl || `https://${input.sharepointHost}${sitePath}`,
        folders: rows
          .filter((r) => r.folder)
          .map((r) => ({ id: r.id, name: r.name, webUrl: r.webUrl, driveId: r.parentReference?.driveId ?? "" })),
      }
    },
  }
}

/** Microsoft's own error code and message, with what was being read. Never includes the token. */
export function graphErrorText(status: number, bodyText: string, what: string): string {
  let detail = ""
  try {
    const e = (JSON.parse(bodyText) as { error?: { code?: string; message?: string } }).error
    if (e?.code || e?.message) detail = `: ${[e.code, e.message].filter(Boolean).join(", ")}`.slice(0, 300)
  } catch {
    // not JSON
  }
  const hint = status === 403 || status === 404 ? " (not shared with the provisioning app, or not there)" : ""
  return `Microsoft said ${status} reading ${what}${detail}${hint}.`
}
