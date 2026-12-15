/**
 * General channel folder check (Q499, Luke 15 Dec 2026; switch
 * m365_client_general_check, SQL 0167). The client's General folder against
 * the client_general template (the 8 folders every client Team has today).
 * Shows what is missing; adds only the ones a person ticks. Never renames,
 * moves or removes the client's own extra folders.
 */
import "server-only"

import { and, eq, isNull } from "drizzle-orm"

import { getDb } from "@/db"
import { m365Links } from "@/db/schema"
import { log } from "@/lib/m365/links/campaignFolders.server"
import { missingWriteEnv, provisioningClients } from "@/lib/m365/links/create.server"
import { missingTemplateFolders } from "@/lib/m365/links/folderTemplate"
import { GraphReadError } from "@/lib/m365/links/graph"
import { sameName } from "@/lib/m365/links/previousCampaigns"
import { sitePathOf } from "@/lib/m365/links/scan"
import { latestTemplate } from "@/lib/m365/links/templates.server"

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
const GENERAL = "General"

export type GeneralCheck = { ok: true; total: number; have: number; missing: string[]; webUrl: string } | Fail

/** The client's General folder (CC5 files contract documents under it). */
export async function generalFolder(codeInput: string): Promise<{ ok: true; siteId: string; folderId: string; webUrl: string; template: string[] } | Fail> {
  const missing = missingWriteEnv()
  if (missing.length) return fail(503, `Microsoft 365 writes need the provisioning certificate. Missing: ${missing.join(", ")}.`)
  const template = await latestTemplate("client_general")
  if (!template) return fail(503, "Run SQL 0167 first.")
  const code = codeInput.trim().toLowerCase()
  const [link] = await getDb()
    .select({ webUrl: m365Links.webUrl })
    .from(m365Links)
    .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "client"), eq(m365Links.clientCode, code)))
    .limit(1)
  const sitePath = sitePathOf(link?.webUrl)
  if (!link || !sitePath) return fail(409, "Link this client to its Team first.")
  const { reader, writer } = provisioningClients()
  const [siteId, root] = await Promise.all([writer.siteId(sitePath), reader.listRootFolders(sitePath)])
  const general = root.folders.find((f) => sameName(f.name, GENERAL))
  if (!general) return fail(404, "There is no General folder at the top of this client's library yet. Open the General channel's Files tab in Teams once, then check again.")
  return { ok: true, siteId, folderId: general.id, webUrl: general.webUrl, template: template.folders }
}

export async function clientGeneralCheck(code: string): Promise<GeneralCheck> {
  try {
    const g = await generalFolder(code)
    if (!g.ok) return g
    const have = await provisioningClients().writer.listChildFolderNames(g.siteId, g.folderId)
    const missing = missingTemplateFolders(g.template, have)
    return { ok: true, total: g.template.length, have: g.template.length - missing.length, missing, webUrl: g.webUrl }
  } catch (err) {
    // 403 and 404 from Microsoft mean AV has no grant on the site yet (CC5a shows the grant line for 403).
    const status = err instanceof GraphReadError ? (err.status === 429 ? 429 : err.status === 403 || err.status === 404 ? 403 : 502) : 502
    return fail(status, err instanceof Error ? err.message : "Could not read the General folder.")
  }
}

/** Makes the ticked folders that a fresh check still lists as missing. */
export async function addClientGeneralFolders(code: string, names: string[], actor: string): Promise<{ ok: true; made: string[] } | Fail> {
  const check = await clientGeneralCheck(code)
  if (!check.ok) return check
  const want = new Set(names.map((n) => n.trim().toLowerCase()))
  const todo = check.missing.filter((m) => want.has(m.trim().toLowerCase()))
  if (todo.length === 0) return { ok: true, made: [] }
  const made: string[] = []
  try {
    const g = await generalFolder(code)
    if (!g.ok) return g
    const { writer } = provisioningClients()
    for (const name of todo) if ((await writer.ensureFolder(g.siteId, g.folderId, name)).made) made.push(name)
    await log(code, actor, "general_folders_added", "success", made.join(", ") || "none needed", "client")
    return { ok: true, made }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not add the folders."
    await log(code, actor, "general_folders_added", "failure", `${made.length} made before: ${message}`, "client")
    return fail(502, made.length ? `Made ${made.join(", ")}, then: ${message}` : message)
  }
}
