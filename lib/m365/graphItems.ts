/**
 * Codex phase 2 (P2-3 to P2-5): the Microsoft 365 things a task can link to,
 * read through the injected GraphTransport (tests never call Microsoft).
 *
 * - Email: search and read the person's own mailbox with Mail.ReadBasic
 *   (subject, from, date and the Outlook link; never the body). Ids are
 *   immutable (`Prefer: IdType="ImmutableId"`), so a link survives a move.
 * - Files: a pasted SharePoint or OneDrive address or sharing link resolves
 *   to its drive and item id (`/shares/{id}/driveItem`, and for a plain
 *   site address the site, library and path).
 * - Teams: a "Copy link" message address is checked and kept; nothing reads
 *   the message (no Teams scope).
 *
 * Errors carry only Microsoft's error code (M365AuthError), never a body.
 */
import { MS_GRAPH_BASE_URL, TEAMS_WEB_ORIGIN } from "@/lib/config/endpoints"
import { M365AuthError } from "@/lib/m365/delegatedAuth"
import type { GraphTransport, GraphTransportResponse } from "@/lib/m365/graphTransport"

const MAIL_SEARCH_MAX = 15
const MAIL_QUERY_MAX = 120

/** A Graph message id (REST or immutable): base64 characters, as Graph returns them. */
export const MAIL_ID_RE = /^[A-Za-z0-9+/_=-]{20,512}$/

export type MailSummary = {
  id: string
  subject: string
  from_name: string | null
  from_address: string | null
  received_at: string | null
}

function code(res: GraphTransportResponse): string {
  try {
    const j = JSON.parse(res.bodyText) as { error?: { code?: unknown } }
    const c = j.error?.code
    if (typeof c === "string" && /^[A-Za-z_]{1,64}$/.test(c)) return c
  } catch {
    // not JSON
  }
  return "unknown_error"
}

/** JSON from a Graph body, or {} when it isn't JSON (the body is never thrown or logged). */
function json(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text)
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** decodeURIComponent / decodeURI that answers null for a malformed % sequence. */
function safeDecode(text: string, whole = false): string | null {
  try {
    return whole ? decodeURI(text) : decodeURIComponent(text)
  } catch {
    return null
  }
}

async function graphGet(transport: GraphTransport, token: string, path: string, extra: Record<string, string> = {}) {
  return transport({ method: "GET", url: `${MS_GRAPH_BASE_URL}${path}`, headers: { Authorization: `Bearer ${token}`, ...extra } })
}

const IMMUTABLE = { Prefer: 'IdType="ImmutableId"' }
const MAIL_SELECT = "id,subject,from,receivedDateTime"

function toSummary(m: { id?: unknown; subject?: unknown; from?: unknown; receivedDateTime?: unknown }): MailSummary | null {
  if (typeof m.id !== "string" || !MAIL_ID_RE.test(m.id)) return null
  const addr = (m.from as { emailAddress?: { name?: unknown; address?: unknown } } | undefined)?.emailAddress
  return {
    id: m.id,
    subject: typeof m.subject === "string" && m.subject.trim() ? m.subject.trim() : "(no subject)",
    from_name: typeof addr?.name === "string" && addr.name.trim() ? addr.name.trim() : null,
    from_address: typeof addr?.address === "string" && addr.address.trim() ? addr.address.trim().toLowerCase() : null,
    received_at: typeof m.receivedDateTime === "string" ? m.receivedDateTime : null,
  }
}

/** A search phrase for `$search`: quotes and backslashes dropped, one line, capped. Empty is null. */
export function mailQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const q = raw.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAIL_QUERY_MAX)
  return q || null
}

/** The person's own messages matching `query` (newest first as Graph ranks them), at most 15. */
export async function searchMail(transport: GraphTransport, token: string, query: string): Promise<MailSummary[]> {
  const params = new URLSearchParams({ $search: `"${query}"`, $select: MAIL_SELECT, $top: String(MAIL_SEARCH_MAX) })
  const res = await graphGet(transport, token, `/me/messages?${params.toString()}`, IMMUTABLE)
  if (res.status < 200 || res.status >= 300) throw new M365AuthError(code(res), res.status)
  const body = json(res.bodyText) as { value?: unknown[] }
  return (Array.isArray(body.value) ? body.value : [])
    .map((m) => toSummary(m as Record<string, unknown>))
    .filter((m): m is MailSummary => m != null)
}

/** One of the person's own messages, with its Outlook on the web link; null when it isn't theirs or is gone. */
export async function readMail(transport: GraphTransport, token: string, id: string): Promise<(MailSummary & { web_link: string | null }) | null> {
  if (!MAIL_ID_RE.test(id)) return null
  const res = await graphGet(transport, token, `/me/messages/${encodeURIComponent(id)}?$select=${MAIL_SELECT},webLink`, IMMUTABLE)
  if (res.status === 404 || res.status === 400) return null
  if (res.status < 200 || res.status >= 300) throw new M365AuthError(code(res), res.status)
  const m = json(res.bodyText)
  const summary = toSummary(m)
  if (!summary) return null
  const link = typeof m.webLink === "string" && /^https:\/\//.test(m.webLink) ? m.webLink : null
  return { ...summary, web_link: link }
}

/** A link label for an email: subject, sender and day, one line, up to 300, no angle brackets. */
export function mailLabel(m: MailSummary): string {
  const from = m.from_name ?? m.from_address
  const day = m.received_at?.slice(0, 10) ?? null
  return [m.subject, from, day]
    .filter(Boolean)
    .join(" · ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 300)
}

// --- Teams ----------------------------------------------------------------

const TEAMS_HOSTS = new Set(["teams.microsoft.com", "teams.cloud.microsoft"])

/**
 * A Teams "Copy link" message address, kept with only the ids that open it
 * (thread, message, and groupId, tenantId, parentMessageId when present).
 * Null for anything else.
 */
export function parseTeamsMessageLink(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2000) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" || !TEAMS_HOSTS.has(url.hostname) || url.username || url.password) return null
  const m = url.pathname.match(/^\/l\/message\/([^/]+)\/(\d{1,20})\/?$/)
  if (!m) return null
  const thread = safeDecode(m[1])
  if (!thread || !/^19:[A-Za-z0-9._@:-]{1,200}$/.test(thread)) return null
  const keep = new URLSearchParams()
  for (const key of ["tenantId", "groupId", "parentMessageId"]) {
    const v = url.searchParams.get(key)
    if (v && /^[A-Za-z0-9-]{1,64}$/.test(v)) keep.set(key, v)
  }
  const qs = keep.toString()
  return `${TEAMS_WEB_ORIGIN}/l/message/${encodeURIComponent(thread)}/${m[2]}${qs ? `?${qs}` : ""}`
}

// --- Files ----------------------------------------------------------------

export type FilePlace = { kind: "site" | "onedrive"; url: string; sitePath: string | null }

/**
 * Where a pasted file address lives: a SharePoint site on the tenant host
 * (`/sites/...` or a sharing link `/:x:/s/...`) or a personal OneDrive
 * (`<tenant>-my.sharepoint.com`). Null for anything else.
 */
export function classifyFileUrl(raw: unknown, sharepointHost: string): FilePlace | null {
  if (typeof raw !== "string" || raw.length > 2000) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.username || url.password) return null
  const host = url.hostname.toLowerCase()
  const tenant = sharepointHost.toLowerCase().replace(/\.sharepoint\.com$/, "")
  if (host === `${tenant}-my.sharepoint.com`) return { kind: "onedrive", url: url.toString(), sitePath: null }
  if (host !== sharepointHost.toLowerCase()) return null
  // /sites/<name>/…, a sharing link /:x:/s/<name>/…, or /:x:/r/sites/<name>/….
  const site = url.pathname.match(/^\/(?:sites\/|:[a-z]:\/s\/|:[a-z]:\/r\/sites\/)([^/]+)/i)
  return { kind: "site", url: url.toString(), sitePath: site ? `/sites/${site[1]}` : null }
}

/** Graph's share id for a URL: "u!" and the URL in unpadded base64url. */
export function shareIdFor(url: string): string {
  return `u!${Buffer.from(url, "utf8").toString("base64url")}`
}

export type DriveItemRef = { driveId: string; itemId: string; name: string; webUrl: string | null; siteUrl: string | null }

const ITEM_ID_RE = /^[A-Za-z0-9!_-]{1,200}$/

function toItem(j: Record<string, unknown>): DriveItemRef | null {
  const driveId = (j.parentReference as { driveId?: unknown } | undefined)?.driveId
  if (typeof j.id !== "string" || !ITEM_ID_RE.test(j.id) || typeof driveId !== "string" || !ITEM_ID_RE.test(driveId)) return null
  if (j.folder) return null
  const sp = j.sharepointIds as { siteUrl?: unknown } | undefined
  return {
    driveId,
    itemId: j.id,
    name: typeof j.name === "string" && j.name.trim() ? j.name.trim() : "File",
    webUrl: typeof j.webUrl === "string" && /^https:\/\//.test(j.webUrl) ? j.webUrl : null,
    siteUrl: typeof sp?.siteUrl === "string" ? sp.siteUrl : null,
  }
}

const ITEM_SELECT = "id,name,webUrl,parentReference,folder,sharepointIds"

/**
 * The file a pasted address points at: first as a share (works for sharing
 * links and plain addresses), then, for a plain site address, by site,
 * library and path. Null when it can't be found with this token (or is a
 * folder).
 */
export async function resolveFileUrl(transport: GraphTransport, token: string, place: FilePlace): Promise<DriveItemRef | null> {
  const shared = await graphGet(transport, token, `/shares/${shareIdFor(place.url)}/driveItem?$select=${ITEM_SELECT}`)
  if (shared.status >= 200 && shared.status < 300) return toItem(json(shared.bodyText))
  if (place.kind !== "site" || !place.sitePath) return null
  const url = new URL(place.url)
  if (url.pathname.startsWith("/:")) return null
  const host = url.hostname
  // sitePath comes from the URL's pathname, so it is already percent-encoded.
  const site = await graphGet(transport, token, `/sites/${host}:${place.sitePath}?$select=id`)
  if (site.status < 200 || site.status >= 300) return null
  const siteId = json(site.bodyText).id
  if (typeof siteId !== "string") return null
  const drives = await graphGet(transport, token, `/sites/${encodeURIComponent(siteId)}/drives?$select=id,webUrl`)
  if (drives.status < 200 || drives.status >= 300) return null
  const decoded = safeDecode(`${url.origin}${url.pathname}`, true)
  if (!decoded) return null
  const fileUrl = decoded.toLowerCase()
  const list = (json(drives.bodyText) as { value?: Array<{ id?: unknown; webUrl?: unknown }> }).value ?? []
  for (const d of list) {
    if (typeof d.id !== "string" || typeof d.webUrl !== "string") continue
    const root = safeDecode(d.webUrl, true)?.toLowerCase().replace(/\/+$/, "")
    if (!root || !fileUrl.startsWith(`${root}/`)) continue
    const rest = decoded.slice(root.length + 1)
    const item = await graphGet(
      transport,
      token,
      `/drives/${encodeURIComponent(d.id)}/root:/${rest.split("/").map(encodeURIComponent).join("/")}?$select=${ITEM_SELECT}`,
    )
    return item.status >= 200 && item.status < 300 ? toItem(json(item.bodyText)) : null
  }
  return null
}

/** The current web address of a drive item (it follows renames and moves); null when it can't be read. */
export async function driveItemWebUrl(transport: GraphTransport, token: string, driveId: string, itemId: string): Promise<string | null> {
  if (!ITEM_ID_RE.test(driveId) || !ITEM_ID_RE.test(itemId)) return null
  const res = await graphGet(transport, token, `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}?$select=webUrl`)
  if (res.status < 200 || res.status >= 300) return null
  const u = json(res.bodyText).webUrl
  return typeof u === "string" && /^https:\/\//.test(u) ? u : null
}

/** Stored ref for a file link: `site:` or `me:` (personal OneDrive, owner only), then drive and item. */
export function fileRef(kind: FilePlace["kind"], item: Pick<DriveItemRef, "driveId" | "itemId">): string {
  return `${kind === "site" ? "site" : "me"}:${item.driveId}/${item.itemId}`
}

export function parseFileRef(ref: string): { kind: FilePlace["kind"]; driveId: string; itemId: string } | null {
  const m = ref.match(/^(site|me):([A-Za-z0-9!_-]{1,200})\/([A-Za-z0-9!_-]{1,200})$/)
  return m ? { kind: m[1] === "site" ? "site" : "onedrive", driveId: m[2], itemId: m[3] } : null
}

// --- File search (Codex phase 4) --------------------------------------------

export type DriveItemHit = { name: string; web_url: string; modified_at: string | null; snippet: string | null }

/**
 * SharePoint and OneDrive files the person can open, by name and content
 * (`POST /search/query`, entity driveItem, their own Files.Read.All token, so
 * Microsoft trims the results to what they may open). `more` when Microsoft
 * says further results exist. The summary has Microsoft's <c0> highlight tags,
 * which are stripped.
 */
export async function searchDriveItems(
  transport: GraphTransport,
  token: string,
  q: string,
  size: number,
): Promise<{ items: DriveItemHit[]; more: boolean }> {
  const res = await transport({
    method: "POST",
    url: `${MS_GRAPH_BASE_URL}/search/query`,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      requests: [{ entityTypes: ["driveItem"], query: { queryString: q.slice(0, 200) }, from: 0, size, fields: ["name", "webUrl", "lastModifiedDateTime"] }],
    }),
  })
  if (res.status < 200 || res.status >= 300) throw new M365AuthError(code(res), res.status)
  const container = ((json(res.bodyText).value as Array<{ hitsContainers?: unknown[] }> | undefined)?.[0]?.hitsContainers?.[0] ?? {}) as {
    hits?: Array<{ summary?: unknown; resource?: Record<string, unknown> }>
    moreResultsAvailable?: unknown
  }
  const items: DriveItemHit[] = []
  for (const hit of container.hits ?? []) {
    const r = hit.resource ?? {}
    if (typeof r.name !== "string" || typeof r.webUrl !== "string" || !/^https:\/\//.test(r.webUrl)) continue
    items.push({
      name: r.name.slice(0, 300),
      web_url: r.webUrl,
      modified_at: typeof r.lastModifiedDateTime === "string" ? r.lastModifiedDateTime : null,
      snippet: typeof hit.summary === "string" ? hit.summary.replace(/<\/?c0>|<ddd\/>/g, "").replace(/\s+/g, " ").trim().slice(0, 300) || null : null,
    })
  }
  return { items, more: container.moreResultsAvailable === true }
}
