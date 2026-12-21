/**
 * Phase 1 Graph writes for "create a campaign", on the AssembledView
 * Provisioning app with a certificate token:
 *   POST /teams/{id}/channels                      Channel.Create (standard, or private for NDA prospects)
 *   POST /sites/{site id}/drive/items/{id}/children Sites.Selected, write, per site
 *   POST /teams/{id}/members                       TeamMember.ReadWrite.All
 *   PATCH /teams/{id}/channels/{id}                ChannelSettings.ReadWrite.All (rename only)
 *   PATCH /sites/{site id}/drive/items/{id}        Sites.Selected, write (rename, or move within the library)
 *   POST /teams/{id}/channels/{id}/archive|unarchive  ChannelSettings.ReadWrite.All
 * POST makes something new; a folder that already exists is reused, never
 * replaced. Renames only run from the Teams audit's Fix after a person ticks
 * the change (campaignAudit.server.ts). Folder moves and archives only run from the
 * zz Previous Campaigns rule and its Move back (previousCampaigns.server.ts); file
 * moves only take an older published plan into 06 (review.server.ts).
 * Nothing here deletes (no DELETE).
 */
import { MS_GRAPH_BASE_URL } from "@/lib/config/endpoints"
import type { GraphTransport, GraphTransportResponse } from "@/lib/m365/graphTransport"
import { graphErrorText, GraphReadError } from "@/lib/m365/links/graph"

type MadeChannel = { id: string; webUrl: string | null }
export type MadeFolder = { id: string; name: string; webUrl: string; driveId: string }

export type GraphWriter = {
  /** A standard channel, or a private one when `privateMembers` is given (first = owner, NDA prospects). */
  /** A standard channel is shown in every member's channel list (isFavoriteByDefault, Q916) unless `hidden`. */
  createChannel(teamId: string, displayName: string, description: string, opts?: { privateMembers?: string[]; hidden?: boolean }): Promise<MadeChannel>
  siteId(sitePath: string): Promise<string>
  /** A folder under parentId ("root" for the library root), made if missing. `made` is false when it was already there. */
  ensureFolder(siteId: string, parentId: string, name: string): Promise<MadeFolder & { made: boolean }>
  /** Adds a staff member to the Team (member role). True when added or already there. */
  addMember(teamId: string, email: string): Promise<void>
  /** Renames a channel. Teams renames its SharePoint folder by itself a little later. */
  renameChannel(teamId: string, channelId: string, displayName: string): Promise<void>
  /** Renames a folder or file. Fails (409) if the name is taken: never replaces. */
  renameItem(siteId: string, itemId: string, name: string): Promise<{ name: string; webUrl: string }>
  /** One item's current name and address, read by id. */
  getItem(siteId: string, itemId: string): Promise<{ name: string; webUrl: string }>
  /** One channel's type and whether it is archived. */
  getChannel(teamId: string, channelId: string): Promise<{ displayName: string; membershipType: string; isArchived: boolean; description: string }>
  /** Sets a channel's description (not its name, so Teams leaves its folder alone). Fails on an archived channel. */
  setChannelDescription(teamId: string, channelId: string, description: string): Promise<void>
  /** Archives a channel: read only, posts kept, can be unarchived. The library's permissions are left alone. */
  archiveChannel(teamId: string, channelId: string): Promise<void>
  unarchiveChannel(teamId: string, channelId: string): Promise<void>
  /** Archives a whole Team (TeamSettings.ReadWrite.All): read only, nothing deleted, reversible. Microsoft finishes it in the background. */
  archiveTeam(teamId: string): Promise<void>
  unarchiveTeam(teamId: string): Promise<void>
  /** Whether Microsoft shows the Team as archived now (archive and unarchive land a little after the call). */
  teamIsArchived(teamId: string): Promise<boolean>
  /**
   * Makes a private Microsoft 365 group (Group.Create) whose site will be
   * /sites/<mailNickname>. Owners and members are set here: Microsoft locks a
   * group an app makes with no owner. Returns the group id (the Team id later).
   */
  createGroup(input: { displayName: string; mailNickname: string; description: string; owners: string[]; members: string[]; isPublic: boolean }): Promise<string>
  /** Turns a group into a Team (Team.Create). Already a Team counts as done. Microsoft finishes it in the background. */
  teamFromGroup(groupId: string): Promise<void>
  /** The id of a site's document library (a copy into it names the drive). */
  driveId(siteId: string): Promise<string>
  /** Starts a copy of a file or folder into another folder, maybe on another site. Microsoft copies in the background. Fails (409) if the name is taken. */
  copyItem(siteId: string, itemId: string, to: { driveId: string; folderId: string }, name: string): Promise<void>
  /** The id of the library's top folder (root). */
  rootId(siteId: string): Promise<string>
  /** An item's name, address and the id of the folder it sits in. */
  getItemPlace(siteId: string, itemId: string): Promise<{ name: string; webUrl: string; parentId: string; parentPath: string }>
  /** Moves a folder or file into another folder of the same library, keeping its id (and its name unless `name` is given). Fails (409) if the name is taken there. */
  moveItem(siteId: string, itemId: string, newParentId: string, name?: string): Promise<{ webUrl: string }>
  /** Names of the folders directly inside a folder (phase B: missing folders). */
  listChildFolderNames(siteId: string, parentId: string): Promise<string[]>
  /** Files and folders directly inside a folder (phase D: the response files in 04). */
  listChildren(siteId: string, parentId: string): Promise<DriveChild[]>
  /**
   * A file's bytes (phase D). Read through Graph's short-lived download address,
   * which never gets the token. Refuses a file over `maxBytes` before reading it.
   */
  downloadFile(siteId: string, itemId: string, maxBytes: number): Promise<{ name: string; bytes: Uint8Array }>
  /**
   * Uploads a new file into a folder. Never overwrites: if the name is taken it
   * becomes "name (2).ext", "name (3).ext" and so on. Returns the name used.
   */
  uploadNewFile(
    siteId: string,
    parentId: string,
    name: string,
    bytes: Uint8Array,
    opts?: { adoptSameSize?: boolean },
  ): Promise<{ name: string; webUrl: string; id?: string; adopted?: boolean }>
}

/** Graph's simple upload limit; bigger files go through an upload session. */
export const SIMPLE_UPLOAD_MAX = 4 * 1024 * 1024
/** Upload session chunk: a multiple of 320 KiB, as Graph asks. */
const UPLOAD_CHUNK = 320 * 1024 * 12

/** "brief.pdf" -> "brief (2).pdf" for n = 2. Pure. */
export function numberedName(name: string, n: number): string {
  if (n <= 1) return name
  const dot = name.lastIndexOf(".")
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
}

type DriveItem = { id: string; name: string; webUrl: string; parentReference?: { driveId?: string } }

export type DriveChild = { id: string; name: string; isFolder: boolean; size: number; webUrl: string; modified: string | null }

/** Reads bytes from a pre-authorised download address (no token). */
export type DownloadTransport = (url: string) => Promise<{ status: number; bytes: Uint8Array }>

const fetchDownloadTransport: DownloadTransport = async (url) => {
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(60_000) })
  return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) }
}

/** Sends file bytes (the shared GraphTransport carries text only). */
export type BytesTransport = (req: { method: string; url: string; headers: Record<string, string>; body: Uint8Array }) => Promise<GraphTransportResponse>

const fetchBytesTransport: BytesTransport = async (req) => {
  const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body as unknown as BodyInit })
  const headers: Record<string, string> = {}
  res.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v
  })
  return { status: res.status, headers, bodyText: await res.text() }
}

export function createGraphWriter(input: {
  transport: GraphTransport
  token: () => Promise<string>
  sharepointHost: string
  baseUrl?: string
  bytesTransport?: BytesTransport
  downloadTransport?: DownloadTransport
}): GraphWriter {
  const base = input.baseUrl ?? MS_GRAPH_BASE_URL

  async function call(
    method: "GET" | "POST" | "PUT" | "PATCH",
    path: string,
    what: string,
    body?: unknown,
    ok: number[] = [],
    raw?: { bytes: Uint8Array; url?: string; headers?: Record<string, string> },
  ): Promise<{ status: number; json: unknown }> {
    // An upload session URL is pre-authorised by Graph: it never gets the token.
    const headers: Record<string, string> = raw?.url ? { ...(raw.headers ?? {}) } : { Authorization: `Bearer ${await input.token()}`, ...(raw?.headers ?? {}) }
    if (body && !raw) headers["Content-Type"] = "application/json"
    const url = raw?.url ?? `${base}${path}`
    const res = raw
      ? await (input.bytesTransport ?? fetchBytesTransport)({ method, url, headers, body: raw.bytes })
      : await input.transport({ method, url, headers, body: body ? JSON.stringify(body) : null })
    if (res.status === 429) throw new GraphReadError(429, `Microsoft is busy. Try again in ${res.headers["retry-after"] ?? "a minute"} seconds.`)
    if ((res.status < 200 || res.status >= 300) && !ok.includes(res.status)) throw new GraphReadError(res.status, graphErrorText(res.status, res.bodyText, what))
    let json: unknown = null
    try {
      json = res.bodyText ? JSON.parse(res.bodyText) : null
    } catch {
      json = null
    }
    return { status: res.status, json }
  }

  const folder = (d: DriveItem): MadeFolder => ({ id: d.id, name: d.name, webUrl: d.webUrl, driveId: d.parentReference?.driveId ?? "" })

  return {
    async createChannel(teamId, displayName, description, opts) {
      const people = opts?.privateMembers
      // A private channel made by an app must name its people, with at least one owner (Graph rule).
      const members = people?.map((email, i) => ({
        "@odata.type": "#microsoft.graph.aadUserConversationMember",
        roles: i === 0 ? ["owner"] : [],
        "user@odata.bind": `${base}/users('${email}')`,
      }))
      const body = { displayName, description, membershipType: people ? "private" : "standard", ...(members ? { members } : {}) }
      const path = `/teams/${encodeURIComponent(teamId)}/channels`
      const what = `a new channel "${displayName}"`
      const showForAll = !people && !opts?.hidden
      // Microsoft documents isFavoriteByDefault for Create team only (Q916). If a tenant refuses it here,
      // the channel is still made, just not shown for everyone: never fail a set-up over it.
      const { json } = showForAll
        ? await call("POST", path, what, { ...body, isFavoriteByDefault: true }).catch((err: unknown) => {
            if (!(err instanceof GraphReadError && err.status === 400)) throw err
            console.warn("[m365 createChannel] isFavoriteByDefault refused, made without it:", err.message)
            return call("POST", path, what, body)
          })
        : await call("POST", path, what, body)
      const c = json as { id?: string; webUrl?: string }
      if (!c?.id) throw new GraphReadError(502, "Microsoft made the channel but gave no id.")
      return { id: c.id, webUrl: c.webUrl ?? null }
    },
    async createGroup(g) {
      const bind = (emails: string[]) => emails.map((e) => `${base}/users/${e}`)
      const { json } = await call("POST", "/groups", `a new group "${g.displayName}"`, {
        displayName: g.displayName,
        mailNickname: g.mailNickname,
        description: g.description,
        groupTypes: ["Unified"],
        mailEnabled: true,
        securityEnabled: false,
        visibility: g.isPublic ? "Public" : "Private",
        "owners@odata.bind": bind(g.owners),
        "members@odata.bind": bind([...new Set([...g.owners, ...g.members])]),
      })
      const id = (json as { id?: string } | null)?.id
      if (!id) throw new GraphReadError(502, "Microsoft made the group but gave no id.")
      return id
    },
    async teamFromGroup(groupId) {
      const made = await call(
        "POST",
        "/teams",
        "making the Team",
        {
          "template@odata.bind": `${base}/teamsTemplates('standard')`,
          "group@odata.bind": `${base}/groups('${encodeURIComponent(groupId)}')`,
        },
        [409],
      )
      // 409 is only fine when the group really is a Team already.
      if (made.status === 409) await call("GET", `/teams/${encodeURIComponent(groupId)}?$select=id`, "the Team")
    },
    async driveId(siteId) {
      const { json } = await call("GET", `/sites/${encodeURIComponent(siteId)}/drive?$select=id`, "the site's library")
      const id = (json as { id?: string } | null)?.id
      if (!id) throw new GraphReadError(502, "Microsoft gave no id for the site's library.")
      return id
    },
    async copyItem(siteId, itemId, to, name) {
      await call(
        "POST",
        `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(itemId)}/copy?@microsoft.graph.conflictBehavior=fail`,
        `copying "${name}"`,
        { parentReference: { driveId: to.driveId, id: to.folderId }, name },
      )
    },
    async siteId(sitePath) {
      if (!/^\/sites\/[A-Za-z0-9._-]+$/.test(sitePath)) throw new GraphReadError(400, "Not a site address.")
      const { json } = await call("GET", `/sites/${input.sharepointHost}:${sitePath}?$select=id`, `the site ${sitePath}`)
      const id = (json as { id?: string })?.id
      if (!id) throw new GraphReadError(502, `Microsoft gave no id for the site ${sitePath}.`)
      return id
    },
    async ensureFolder(siteId, parentId, name) {
      const parent = parentId === "root" ? "root" : `items/${encodeURIComponent(parentId)}`
      const drive = `/sites/${encodeURIComponent(siteId)}/drive`
      const made = await call(
        "POST",
        `${drive}/${parent}/children`,
        `the folder "${name}"`,
        { name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" },
        [409],
      )
      if (made.status !== 409) return { ...folder(made.json as DriveItem), made: true }
      // Already there: read it by path and reuse it.
      const { json } = await call("GET", `${drive}/${parent}:/${encodeURIComponent(name)}?$select=id,name,webUrl,parentReference`, `the folder "${name}"`)
      return { ...folder(json as DriveItem), made: false }
    },
    async addMember(teamId, email) {
      await call(
        "POST",
        `/teams/${encodeURIComponent(teamId)}/members`,
        `adding ${email} to the Team`,
        {
          "@odata.type": "#microsoft.graph.aadUserConversationMember",
          roles: [],
          "user@odata.bind": `${base}/users('${email}')`,
        },
        [409],
      )
    },
    async renameChannel(teamId, channelId, displayName) {
      await call(
        "PATCH",
        `/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}`,
        `renaming the channel to "${displayName}"`,
        { displayName },
      )
    },
    async renameItem(siteId, itemId, name) {
      const { json } = await call(
        "PATCH",
        `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(itemId)}?@microsoft.graph.conflictBehavior=fail`,
        `renaming to "${name}"`,
        { name },
      )
      const d = json as { name?: string; webUrl?: string } | null
      return { name: d?.name ?? name, webUrl: d?.webUrl ?? "" }
    },
    async getItem(siteId, itemId) {
      const { json } = await call("GET", `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(itemId)}?$select=name,webUrl`, "the folder")
      const d = json as { name?: string; webUrl?: string } | null
      return { name: d?.name ?? "", webUrl: d?.webUrl ?? "" }
    },
    async getChannel(teamId, channelId) {
      const { json } = await call(
        "GET",
        `/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}?$select=id,displayName,description,membershipType,isArchived`,
        "the channel",
      )
      const c = json as { displayName?: string; description?: string | null; membershipType?: string; isArchived?: boolean } | null
      return { displayName: c?.displayName ?? "", membershipType: c?.membershipType ?? "", isArchived: c?.isArchived === true, description: c?.description ?? "" }
    },
    async setChannelDescription(teamId, channelId, description) {
      await call("PATCH", `/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}`, "the channel description", { description })
    },
    async archiveChannel(teamId, channelId) {
      await call("POST", `/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}/archive`, "archiving the channel", {
        shouldSetSpoSiteReadOnlyForMembers: false,
      })
    },
    async unarchiveChannel(teamId, channelId) {
      await call("POST", `/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}/unarchive`, "unarchiving the channel")
    },
    // App-only archive can't set shouldSetSpoSiteReadOnlyForMembers, so no body.
    async archiveTeam(teamId) {
      await call("POST", `/teams/${encodeURIComponent(teamId)}/archive`, "archiving the Team")
    },
    async unarchiveTeam(teamId) {
      await call("POST", `/teams/${encodeURIComponent(teamId)}/unarchive`, "unarchiving the Team")
    },
    async teamIsArchived(teamId) {
      const { json } = await call("GET", `/teams/${encodeURIComponent(teamId)}?$select=isArchived`, "the Team")
      return (json as { isArchived?: boolean } | null)?.isArchived === true
    },
    async rootId(siteId) {
      const { json } = await call("GET", `/sites/${encodeURIComponent(siteId)}/drive/root?$select=id`, "the library")
      const id = (json as { id?: string } | null)?.id
      if (!id) throw new GraphReadError(502, "Microsoft gave no id for the library.")
      return id
    },
    async getItemPlace(siteId, itemId) {
      const { json } = await call(
        "GET",
        `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(itemId)}?$select=name,webUrl,parentReference`,
        "the folder",
      )
      const d = json as { name?: string; webUrl?: string; parentReference?: { id?: string; path?: string } } | null
      return { name: d?.name ?? "", webUrl: d?.webUrl ?? "", parentId: d?.parentReference?.id ?? "", parentPath: d?.parentReference?.path ?? "" }
    },
    async moveItem(siteId, itemId, newParentId, name) {
      const { json } = await call(
        "PATCH",
        `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(itemId)}?@microsoft.graph.conflictBehavior=fail`,
        "moving the folder",
        name ? { parentReference: { id: newParentId }, name } : { parentReference: { id: newParentId } },
      )
      return { webUrl: (json as { webUrl?: string } | null)?.webUrl ?? "" }
    },
    async listChildFolderNames(siteId, parentId) {
      const names: string[] = []
      let path: string | null = `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(parentId)}/children?$select=name,folder`
      for (let page = 0; path && page < 20; page++) {
        const { json } = await call("GET", path, "the campaign folder's contents")
        const j = json as { value?: { name?: string; folder?: unknown }[]; "@odata.nextLink"?: string }
        for (const v of j?.value ?? []) if (v?.name && v.folder) names.push(v.name)
        const next = j?.["@odata.nextLink"]
        path = next && next.startsWith(base) ? next.slice(base.length) : null
      }
      return names
    },
    async listChildren(siteId, parentId) {
      const out: DriveChild[] = []
      let path: string | null = `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(parentId)}/children?$select=id,name,size,webUrl,folder,file,lastModifiedDateTime`
      for (let page = 0; path && page < 20; page++) {
        const { json } = await call("GET", path, "the folder's contents")
        const j = json as { value?: { id?: string; name?: string; size?: number; webUrl?: string; folder?: unknown; lastModifiedDateTime?: string }[]; "@odata.nextLink"?: string }
        for (const v of j?.value ?? []) {
          if (v?.id && v.name) out.push({ id: v.id, name: v.name, isFolder: Boolean(v.folder), size: Number(v.size ?? 0), webUrl: v.webUrl ?? "", modified: v.lastModifiedDateTime ?? null })
        }
        const next = j?.["@odata.nextLink"]
        path = next && next.startsWith(base) ? next.slice(base.length) : null
      }
      return out
    },
    async downloadFile(siteId, itemId, maxBytes) {
      const { json } = await call(
        "GET",
        `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(itemId)}?$select=id,name,size,file,@microsoft.graph.downloadUrl`,
        "the file",
      )
      const meta = json as { name?: string; size?: number; file?: unknown; "@microsoft.graph.downloadUrl"?: string }
      const name = meta?.name ?? "file"
      if (!meta?.file) throw new GraphReadError(400, `${name} is a folder, not a file.`)
      if (Number(meta.size ?? 0) > maxBytes) throw new GraphReadError(413, `${name} is over ${Math.round(maxBytes / 1024 / 1024)} MB.`)
      const url = meta["@microsoft.graph.downloadUrl"]
      if (!isSharePointUrl(url)) throw new GraphReadError(502, "Microsoft gave no download address.")
      const res = await (input.downloadTransport ?? fetchDownloadTransport)(url)
      if (res.status < 200 || res.status >= 300) throw new GraphReadError(res.status, `Microsoft said ${res.status} downloading ${name}.`)
      if (res.bytes.byteLength > maxBytes) throw new GraphReadError(413, `${name} is over ${Math.round(maxBytes / 1024 / 1024)} MB.`)
      return { name, bytes: res.bytes }
    },
    async uploadNewFile(siteId, parentId, name, bytes, opts) {
      const item = `/sites/${encodeURIComponent(siteId)}/drive/items/${encodeURIComponent(parentId)}`
      let free = name
      for (let n = 1; ; n++) {
        if (n > 50) throw new GraphReadError(409, `Too many files called "${name}" in the folder.`)
        free = numberedName(name, n)
        const probe = await call("GET", `${item}:/${encodeURIComponent(free)}?$select=id,size,webUrl,file`, `the file "${free}"`, undefined, [404])
        if (probe.status === 404) break
        // A retry after a run died mid-way: a file of this name and exact size is that run's upload.
        const there = probe.json as { id?: string; size?: number; webUrl?: string; file?: unknown } | null
        if (opts?.adoptSameSize && there?.file && there.size === bytes.byteLength) return { name: free, webUrl: there.webUrl ?? "", id: there.id, adopted: true }
      }
      const target = `${item}:/${encodeURIComponent(free)}:`
      if (bytes.byteLength <= SIMPLE_UPLOAD_MAX) {
        const { json } = await call("PUT", `${target}/content?@microsoft.graph.conflictBehavior=fail`, `uploading "${free}"`, undefined, [], {
          bytes,
          headers: { "Content-Type": "application/octet-stream" },
        })
        const made = json as { id?: string; webUrl?: string } | null
        return { name: free, webUrl: made?.webUrl ?? "", id: made?.id }
      }
      const session = await call("POST", `${target}/createUploadSession`, `starting the upload of "${free}"`, {
        item: { "@microsoft.graph.conflictBehavior": "fail" },
      })
      const uploadUrl = (session.json as { uploadUrl?: string })?.uploadUrl
      if (!isSharePointUrl(uploadUrl)) throw new GraphReadError(502, "Microsoft gave no upload address.")
      let last: unknown = null
      for (let from = 0; from < bytes.byteLength; from += UPLOAD_CHUNK) {
        const to = Math.min(from + UPLOAD_CHUNK, bytes.byteLength)
        const r = await call("PUT", "", `uploading "${free}"`, undefined, [], {
          bytes: bytes.subarray(from, to),
          url: uploadUrl,
          headers: { "Content-Range": `bytes ${from}-${to - 1}/${bytes.byteLength}`, "Content-Type": "application/octet-stream" },
        })
        last = r.json
      }
      const made = last as { id?: string; webUrl?: string } | null
      return { name: free, webUrl: made?.webUrl ?? "", id: made?.id }
    },
  }
}

/** An https address on a sharepoint.com host (the upload session URL gets no token, but is still checked). */
export function isSharePointUrl(u: string | undefined): u is string {
  try {
    const url = new URL(u ?? "")
    return url.protocol === "https:" && url.hostname.toLowerCase().endsWith(".sharepoint.com")
  } catch {
    return false
  }
}

const BAD = /[~#%&*{}+/\\:<>?|'",]/g

/**
 * Teams channel name for a campaign: "<campaign name> - <mba>", at most 50
 * characters, without the characters Teams refuses. The MBA always stays at
 * the end; the campaign name is shortened first.
 */
export function campaignChannelName(campaignName: string, mba: string, prefix = ""): string {
  const suffix = ` - ${mba.trim()}`
  const clean = campaignName.replace(BAD, " ").replace(/\s+/g, " ").trim().replace(/^[._\s]+/, "")
  const room = 50 - suffix.length - prefix.length
  const head = clean.length > room ? clean.slice(0, room).trim() : clean
  const name = head ? `${prefix}${head}${suffix}` : `${prefix}${mba.trim()}`
  return name.replace(/\.+$/, "")
}

/** What a campaign channel becomes 3 months after it ends (Q911-913): "zz - <campaign name> - <mba>", still at most 50 characters. */
export const ZZ_CHANNEL_PREFIX = "zz - "
export const zzChannelName = (campaignName: string, mba: string) => campaignChannelName(campaignName, mba, ZZ_CHANNEL_PREFIX)
/** True for a channel or folder name the zz rule already gave (any case or spacing). */
export const isZzName = (name: string) => /^zz\s*-\s/i.test(name.trim())

/** Same domain as STAFF_ROSTER_EMAIL_DOMAIN (lib/codex/rosterEligibility.ts); kept here so this file has no auth imports. */
const STAFF_ROSTER_EMAIL_DOMAIN = "assembledmedia.com.au"

/** Staff only: Assembled Media addresses. Anyone else is refused before Microsoft is called. */
export function isStaffEmail(email: string): boolean {
  const e = email.trim().toLowerCase()
  // Plain characters only: the address goes into an OData key unencoded.
  return /^[a-z0-9._-]+@[a-z0-9.-]+$/.test(e) && e.endsWith(`@${STAFF_ROSTER_EMAIL_DOMAIN}`)
}
