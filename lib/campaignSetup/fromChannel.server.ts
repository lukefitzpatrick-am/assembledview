/**
 * Campaign path phase B: "Create campaign from this channel" on Admin > M365
 * reconciliation. Makes a phase A shell (new MBA, no Teams call) for a
 * channel made in Teams first, then links that channel and its folder to it
 * (linked by a person, ready). The channel and folder keep their names.
 */
import "server-only"

import { eq } from "drizzle-orm"

import { getDb } from "@/db"
import { campaignSetups, clients, m365ProvisioningLog } from "@/db/schema"
import { createCampaignShell, type ShellOutcome } from "@/lib/campaignSetup/store.server"
import type { SetupInput } from "@/lib/campaignSetup/validate"
import { SHAREPOINT_HOST } from "@/lib/config/endpoints"
import { folderInClientSpace, parsePersonLink } from "@/lib/m365/links/personLink"
import type { NewLink } from "@/lib/m365/links/scan"
import { insertLinks, listActiveLinks } from "@/lib/m365/links/store.server"

/** The scanned folder and channel, as the admin page sends them (checked like a person's link). */
export function parseChannelFolder(raw: unknown): { ok: true; link: NewLink } | { ok: false; error: string } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const parsed = parsePersonLink({ ...b, recordType: "campaign", recordKey: "pending" }, SHAREPOINT_HOST)
  if ("error" in parsed) return { ok: false, error: parsed.error }
  if (!parsed.link.itemId || !parsed.link.teamId) return { ok: false, error: "The folder's id and Team are required." }
  return { ok: true, link: parsed.link }
}

export async function createShellFromChannel(
  input: SetupInput,
  folder: NewLink,
  actor: string,
): Promise<ShellOutcome & { linked?: boolean }> {
  const db = getDb()
  const [client] = await db.select({ code: clients.mbaidentifier }).from(clients).where(eq(clients.id, input.clientId)).limit(1)
  const code = (client?.code ?? "").trim().toLowerCase()
  if (!code || code !== folder.clientCode) return { ok: false, status: 400, error: "That channel is in another client's Team." }
  const links = await listActiveLinks()
  if (links === null) return { ok: false, status: 503, error: "Run SQL 0143 first." }
  const clientLink = links.find((l) => l.recordType === "client" && l.recordKey.toLowerCase() === code)
  const away = folderInClientSpace(folder, clientLink)
  if (away) return { ok: false, status: 400, error: away }
  const taken = links.find((l) => l.itemId === folder.itemId)
  if (taken) {
    // The same Create pressed again after it worked: hand back that campaign.
    const [mine] = await db.select({ mba: campaignSetups.mbaNumber }).from(campaignSetups).where(eq(campaignSetups.requestId, input.requestId)).limit(1)
    if (!mine || taken.recordType !== "campaign" || taken.recordKey.toLowerCase() !== mine.mba.toLowerCase()) {
      return { ok: false, status: 409, error: "That folder is already linked. Refresh the page." }
    }
  }

  const out = await createCampaignShell(input, actor)
  if (!out.ok) return out
  const mba = out.value.mba
  const existing = links.find((l) => l.recordType === "campaign" && l.recordKey.toLowerCase() === mba.toLowerCase())
  if (existing) {
    // A replay: linked already, to this folder or (unlikely) another one.
    return existing.itemId === folder.itemId ? { ...out, linked: true } : { ...out, linked: false }
  }
  const stored = await insertLinks([{ ...folder, recordKey: mba }], "person", actor).catch((err) => {
    console.error("[campaign setup] link from channel", err)
    return 0
  })
  await logLink(mba, actor, stored ? "success" : "failure", folder.name)
  if (!stored) {
    return {
      ok: true,
      linked: false,
      value: { ...out.value, warnings: [...out.value.warnings, "The campaign was made but the channel could not be linked. Pick it in the MBA box on Admin > M365 reconciliation and press Link."] },
    }
  }
  return { ...out, linked: true }
}

async function logLink(mba: string, actor: string, outcome: "success" | "failure", name: string) {
  try {
    await getDb().insert(m365ProvisioningLog).values({ entityType: "campaign", entityId: mba, action: "campaign_from_channel", actor, outcome, error: outcome === "failure" ? `link to ${name} failed` : name })
  } catch (err) {
    console.error("[campaign setup] provisioning log", err)
  }
}
