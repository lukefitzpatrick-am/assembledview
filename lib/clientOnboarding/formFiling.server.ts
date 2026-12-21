/**
 * Client information form in Teams (Q895): a returned form uploaded to AV is filed
 * into the client's General > 07. Admin, and a form someone saved there by hand
 * can be read from there. Uses the provisioning app's existing write grant on
 * /sites/cli-* (the same as contract filing); no new Microsoft permission.
 * Never replaces a file: a same-name, same-size file is kept, another gets " (2)".
 */
import "server-only"

import { eq } from "drizzle-orm"

import { getDb } from "@/db"
import { clients } from "@/db/schema"
import { prefillFileProblem } from "@/lib/campaignSetup/avaPrefill"
import { log } from "@/lib/m365/links/campaignFolders.server"
import { generalFolder } from "@/lib/m365/links/clientGeneral.server"
import { provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"

import { readDocument, type DetailsResult } from "./details.server"
import type { PitchFile } from "./details"

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

const FILED = "client_form_filed"
const ADMIN = "07. Admin"
const READ_MAX = 4 * 1024 * 1024

export type FormFiled = { ok: true; name: string; kept: boolean; folder: string } | Fail

async function codeOf(clientId: number): Promise<string | null> {
  const [c] = await getDb().select({ code: clients.mbaidentifier }).from(clients).where(eq(clients.id, clientId)).limit(1)
  return (c?.code ?? "").trim().toLowerCase() || null
}

/** General > 07. Admin on the client's Team site; made when `make` and missing. Null folder id when missing and not made. */
async function adminFolder(code: string, make: boolean): Promise<{ ok: true; siteId: string; folderId: string | null; folder: string } | Fail> {
  const g = await generalFolder(code)
  if (!g.ok) return g
  const name = g.template.find((f) => /admin/i.test(f)) ?? ADMIN
  const { writer } = provisioningClients()
  if (make) return { ok: true, siteId: g.siteId, folderId: (await writer.ensureFolder(g.siteId, g.folderId, name)).id, folder: name }
  const found = (await writer.listChildren(g.siteId, g.folderId)).find((c) => c.isFolder && c.name.trim().toLowerCase() === name.toLowerCase())
  return { ok: true, siteId: g.siteId, folderId: found?.id ?? null, folder: name }
}

const graphFail = (err: unknown, what: string): Fail =>
  err instanceof GraphReadError
    ? fail(err.status === 403 || err.status === 404 ? 403 : 502, `${what} Microsoft answered ${err.status}: AV may not have write access to this client's Team yet (see the Teams card).`)
    : fail(502, err instanceof Error ? `${what} ${err.message}` : what)

/** Files a returned form into General > 07. Admin. A failure is reported, never thrown: the read goes on without it. */
export async function fileReturnedForm(clientId: number, fileName: string, bytes: Uint8Array, actor: string): Promise<FormFiled> {
  const code = await codeOf(clientId)
  if (!code) return fail(409, "Not filed in Teams: this client has no code yet.")
  try {
    const admin = await adminFolder(code, true)
    if (!admin.ok) {
      await log(code, actor, FILED, "failure", admin.error, "client")
      return fail(admin.status, `Not filed in Teams: ${admin.error}`)
    }
    const up = await provisioningClients().writer.uploadNewFile(admin.siteId, admin.folderId!, fileName, bytes, { adoptSameSize: true })
    await log(code, actor, FILED, "success", `${up.adopted ? "already there" : "filed"}: ${up.name}`, "client")
    return { ok: true, name: up.name, kept: Boolean(up.adopted), folder: `General > ${admin.folder}` }
  } catch (err) {
    const f = graphFail(err, "Not filed in Teams.")
    await log(code, actor, FILED, "failure", f.error, "client").catch(() => undefined)
    return f
  }
}

/** The files AV can read in General > 07. Admin (top level only). */
export async function listSavedForms(clientId: number): Promise<{ ok: true; files: PitchFile[]; folder: string } | Fail> {
  const code = await codeOf(clientId)
  if (!code) return fail(409, "This client has no code yet.")
  try {
    const admin = await adminFolder(code, false)
    if (!admin.ok) return admin
    if (!admin.folderId) return { ok: true, files: [], folder: `General > ${admin.folder}` }
    const items = await provisioningClients().writer.listChildren(admin.siteId, admin.folderId)
    const files = items
      .filter((c) => !c.isFolder && !prefillFileProblem(c.name, c.size))
      .sort((a, b) => (b.modified ?? "").localeCompare(a.modified ?? ""))
      .map((c): PitchFile => ({ id: c.id, name: c.name, folder: null }))
    return { ok: true, files, folder: `General > ${admin.folder}` }
  } catch (err) {
    return graphFail(err, "Could not read the client's Team.")
  }
}

/** Reads one listed file from General > 07. Admin, as an upload is read. Only an id from the listing is read. */
export async function readSavedForm(clientId: number, clientName: string, itemId: string): Promise<DetailsResult> {
  const listed = await listSavedForms(clientId)
  if (!listed.ok) return listed
  if (!listed.files.some((f) => f.id === itemId)) return fail(404, "That file is not in the client's Admin folder.")
  const code = (await codeOf(clientId))!
  try {
    const admin = await adminFolder(code, false)
    if (!admin.ok) return admin
    const file = await provisioningClients().writer.downloadFile(admin.siteId, itemId, READ_MAX)
    const problem = prefillFileProblem(file.name, file.bytes.byteLength)
    if (problem) return fail(400, problem)
    return readDocument(clientName, file.name, Buffer.from(file.bytes))
  } catch (err) {
    return graphFail(err, "Could not read that file.")
  }
}
