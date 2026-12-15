/**
 * CC5a, the Teams step of a client set-up (Q538 to Q540, built on what AV has
 * today). It reads the client's Team link and its General folders, adds the
 * ticked missing General folders, and files the contract drafts and signed
 * copies into General > 03. Contracts. CC5b: makes the client's Team in AV
 * (createClientTeam) and copies a won opportunity's pitch files across
 * (copyOpportunityFiles, copy never move). Nothing here renames, moves or deletes.
 */
import "server-only"

import { and, desc, eq, isNull } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, clientSetups, m365Links, m365ProvisioningLog, opportunities } from "@/db/schema"
import { contractFilesForFiling } from "@/lib/clientOnboarding/contracts.server"
import { log } from "@/lib/m365/links/campaignFolders.server"
import { addClientGeneralFolders, clientGeneralCheck, generalFolder, type GeneralCheck } from "@/lib/m365/links/clientGeneral.server"
import { copyOpportunityFiles, createClientTeam, type ClientTeamResult, type CopyResult } from "@/lib/m365/links/clientTeam.server"
import { provisioningClients } from "@/lib/m365/links/create.server"

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

const FILED = "contracts_filed"
const COPIED = "pitch_files_copied"

export type TeamsStep = {
  code: string | null
  team: { name: string; webUrl: string | null } | null
  /** Null when there is no Team link yet. */
  general: GeneralCheck | null
  lastFiled: { at: string; by: string | null; detail: string | null } | null
  /** CC5b: what Make the Team starts from. Owners = the person looking plus the account lead (Q691). */
  clientName: string
  suggestedOwners: string[]
  /** The won opportunity the set-up came from, for Copy pitch files. */
  opportunity: { id: number; name: string } | null
  lastCopied: { at: string; by: string | null; detail: string | null } | null
}

type LogLine = { at: string; by: string | null; detail: string | null }

async function clientCode(clientId: number): Promise<string | null> {
  const [c] = await getDb().select({ code: clients.mbaidentifier }).from(clients).where(eq(clients.id, clientId)).limit(1)
  const code = (c?.code ?? "").trim().toLowerCase()
  return code || null
}

async function lastLog(code: string, action: string): Promise<LogLine | null> {
  const [row] = await getDb()
    .select({ at: m365ProvisioningLog.createdAt, by: m365ProvisioningLog.actor, detail: m365ProvisioningLog.error })
    .from(m365ProvisioningLog)
    .where(and(eq(m365ProvisioningLog.entityType, "client"), eq(m365ProvisioningLog.entityId, code), eq(m365ProvisioningLog.action, action), eq(m365ProvisioningLog.outcome, "success")))
    .orderBy(desc(m365ProvisioningLog.createdAt))
    .limit(1)
  return row ?? null
}

/** The set-up's lead and won opportunity. Null before 0168 or with no set-up. */
async function setupFacts(clientId: number): Promise<{ leadEmail: string | null; opportunity: { id: number; name: string } | null }> {
  const [row] = await getDb()
    .select({ leadEmail: clientSetups.leadEmail, oppId: opportunities.id, oppName: opportunities.name })
    .from(clientSetups)
    .leftJoin(opportunities, and(eq(opportunities.id, clientSetups.opportunityId), isNull(opportunities.archivedAt)))
    .where(eq(clientSetups.clientId, clientId))
    .limit(1)
    .catch(() => [])
  return { leadEmail: row?.leadEmail ?? null, opportunity: row?.oppId ? { id: row.oppId, name: row.oppName ?? `Opportunity ${row.oppId}` } : null }
}

export async function readTeamsStep(clientId: number, viewer: string | null = null): Promise<TeamsStep | null> {
  const db = getDb()
  const [client] = await db.select({ name: clients.mpClientName, code: clients.mbaidentifier }).from(clients).where(eq(clients.id, clientId)).limit(1)
  if (!client) return null
  const code = (client.code ?? "").trim().toLowerCase() || null
  const facts = await setupFacts(clientId)
  const suggestedOwners = [...new Set([viewer, facts.leadEmail].filter((e): e is string => Boolean(e)).map((e) => e.toLowerCase()))]
  const base = { clientName: client.name ?? "", suggestedOwners, opportunity: facts.opportunity }
  if (!code) return { code: null, team: null, general: null, lastFiled: null, lastCopied: null, ...base }
  const [[link], lastFiled, lastCopied] = await Promise.all([
    db
      .select({ name: m365Links.name, webUrl: m365Links.webUrl })
      .from(m365Links)
      .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "client"), eq(m365Links.clientCode, code)))
      .limit(1),
    lastLog(code, FILED),
    lastLog(code, COPIED),
  ])
  return {
    code,
    team: link ? { name: link.name ?? code, webUrl: link.webUrl } : null,
    general: link ? await clientGeneralCheck(code) : null,
    lastFiled,
    lastCopied,
    ...base,
  }
}

/** CC5b: AV makes the client's Team "Name-code" on /sites/cli-<code>. Safe to press twice. */
export async function makeTeam(
  clientId: number,
  people: { owners: string[]; members: string[]; isPublic: boolean },
  actor: string,
): Promise<ClientTeamResult | Fail> {
  const [c] = await getDb().select({ name: clients.mpClientName, code: clients.mbaidentifier }).from(clients).where(eq(clients.id, clientId)).limit(1)
  const code = (c?.code ?? "").trim().toLowerCase()
  if (!code) return fail(409, "This client has no code yet.")
  return createClientTeam({ code, displayName: `${(c?.name ?? "").trim() || code}-${code}`, ownerEmails: people.owners, memberEmails: people.members, isPublic: people.isPublic, actor })
}

/** CC5b (Q330): copies the won opportunity's New Business folder into General > 02. Pitch. Never moves. */
export async function copyPitchFiles(clientId: number, actor: string): Promise<CopyResult | Fail> {
  const code = await clientCode(clientId)
  if (!code) return fail(409, "This client has no code yet.")
  const { opportunity } = await setupFacts(clientId)
  if (!opportunity) return fail(409, "This client was not set up from a won opportunity.")
  return copyOpportunityFiles({ opportunityId: opportunity.id, code, actor })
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
