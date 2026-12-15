/**
 * CC5a, the Teams step of a client set-up (Q538 to Q540, built on what AV has
 * today). It reads the client's Team link and its General folders, adds the
 * ticked missing General folders, and files the contract drafts and signed
 * copies into General > 03. Contracts. Making a new Team waits for the
 * Team.Create permission (CC5b). Nothing here renames, moves or deletes.
 */
import "server-only"

import { and, desc, eq, isNull } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, m365Links, m365ProvisioningLog } from "@/db/schema"
import { contractFilesForFiling } from "@/lib/clientOnboarding/contracts.server"
import { log } from "@/lib/m365/links/campaignFolders.server"
import { addClientGeneralFolders, clientGeneralCheck, generalFolder, type GeneralCheck } from "@/lib/m365/links/clientGeneral.server"
import { provisioningClients } from "@/lib/m365/links/create.server"

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

const FILED = "contracts_filed"

export type TeamsStep = {
  code: string | null
  team: { name: string; webUrl: string | null } | null
  /** Null when there is no Team link yet. */
  general: GeneralCheck | null
  lastFiled: { at: string; by: string | null; detail: string | null } | null
}

async function clientCode(clientId: number): Promise<string | null> {
  const [c] = await getDb().select({ code: clients.mbaidentifier }).from(clients).where(eq(clients.id, clientId)).limit(1)
  const code = (c?.code ?? "").trim().toLowerCase()
  return code || null
}

export async function readTeamsStep(clientId: number): Promise<TeamsStep | null> {
  const db = getDb()
  const [exists] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId)).limit(1)
  if (!exists) return null
  const code = await clientCode(clientId)
  if (!code) return { code: null, team: null, general: null, lastFiled: null }
  const [[link], [filed]] = await Promise.all([
    db
      .select({ name: m365Links.name, webUrl: m365Links.webUrl })
      .from(m365Links)
      .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "client"), eq(m365Links.clientCode, code)))
      .limit(1),
    db
      .select({ at: m365ProvisioningLog.createdAt, by: m365ProvisioningLog.actor, detail: m365ProvisioningLog.error })
      .from(m365ProvisioningLog)
      .where(and(eq(m365ProvisioningLog.entityType, "client"), eq(m365ProvisioningLog.entityId, code), eq(m365ProvisioningLog.action, FILED), eq(m365ProvisioningLog.outcome, "success")))
      .orderBy(desc(m365ProvisioningLog.createdAt))
      .limit(1),
  ])
  return {
    code,
    team: link ? { name: link.name ?? code, webUrl: link.webUrl } : null,
    general: link ? await clientGeneralCheck(code) : null,
    lastFiled: filed ? { at: filed.at, by: filed.by, detail: filed.detail } : null,
  }
}

export async function addGeneralFolders(clientId: number, names: string[], actor: string): Promise<{ ok: true; made: string[] } | Fail> {
  const code = await clientCode(clientId)
  if (!code) return fail(409, "This client has no code yet.")
  return addClientGeneralFolders(code, names, actor)
}

/**
 * Uploads every live contract file into General > 03. Contracts (made if missing). A file already
 * there with the same name and size is kept, never replaced, so pressing again files nothing twice.
 */
export async function fileContracts(clientId: number, actor: string): Promise<{ ok: true; filed: string[]; kept: string[] } | Fail> {
  const code = await clientCode(clientId)
  if (!code) return fail(409, "This client has no code yet.")
  const filed: string[] = []
  const kept: string[] = []
  try {
    const files = await contractFilesForFiling(clientId)
    if (files.length === 0) {
      await log(code, actor, FILED, "skipped", "no contract files", "client")
      return fail(409, "There are no contract files to file yet.")
    }
    const g = await generalFolder(code)
    if (!g.ok) {
      await log(code, actor, FILED, "failure", g.error, "client")
      return g
    }
    const contractsName = g.template.find((f) => /contracts/i.test(f)) ?? "03. Contracts"
    const { writer } = provisioningClients()
    const folder = await writer.ensureFolder(g.siteId, g.folderId, contractsName)
    for (const f of files) {
      const up = await writer.uploadNewFile(g.siteId, folder.id, f.name, f.bytes, { adoptSameSize: true })
      ;(up.adopted ? kept : filed).push(up.name)
    }
    await log(code, actor, FILED, "success", `${filed.length} filed, ${kept.length} already there`, "client")
    return { ok: true, filed, kept }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not file the contract documents."
    await log(code, actor, FILED, "failure", `${filed.length} filed before: ${message}`, "client")
    return fail(502, filed.length ? `Filed ${filed.join(", ")}, then: ${message}` : message)
  }
}
