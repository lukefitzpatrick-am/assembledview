/**
 * Phase 1 server side of "Set up in Teams": loads the campaign, its client's
 * link and the folder template, runs provisionCampaign with real Graph calls,
 * and keeps m365_links (status pending, failed, ready) and
 * m365_provisioning_log up to date. Behind the m365_campaign_create switch;
 * writes need the certificate (never the client secret).
 */
import "server-only"

import { and, eq, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clients, m365Links, m365ProvisioningLog, mediaPlanMasters } from "@/db/schema"
import { setCampaignFollow } from "@/lib/campaignFollows/store.server"
import { SHAREPOINT_HOST, TEAMS_WEB_ORIGIN } from "@/lib/config/endpoints"
import { isMarkerApplied } from "@/lib/db/markers"
import { createFetchGraphTransport } from "@/lib/m365/graphTransport"
import { createCertGraphToken } from "@/lib/m365/links/certToken"
import { createGraphReader, GraphReadError } from "@/lib/m365/links/graph"
import { ChannelClashError, provisionCampaign, type CampaignLinkState, type ProvisionResult } from "@/lib/m365/links/provision"
import { sitePathOf } from "@/lib/m365/links/scan"
import { latestCampaignTemplate } from "@/lib/m365/links/templates.server"
import { clientSitePath } from "@/lib/m365/links/siteGrant"
import { grantSiteWrite, noSiteAccessText } from "@/lib/m365/links/siteGrant.server"
import { createGraphWriter } from "@/lib/m365/links/write"

/** Microsoft can take a few seconds to honour a new site grant. */
const GRANT_WAIT_MS = process.env.NODE_ENV === "test" ? 0 : 5000

export const LINKS_STATUS_MARKER = "0149_m365_links_status"

const CERT_ENV = ["M365_TENANT_ID", "M365_PROVISIONING_CLIENT_ID", "M365_PROVISIONING_CERT_PEM_BASE64"] as const

export function missingWriteEnv(): string[] {
  return CERT_ENV.filter((n) => !process.env[n]?.trim())
}

/** Graph reader and writer on the provisioning certificate. Call only after missingWriteEnv() is empty. */
export function provisioningClients() {
  const transport = createFetchGraphTransport()
  const token = createCertGraphToken({
    credentials: {
      tenantId: process.env.M365_TENANT_ID!.trim(),
      clientId: process.env.M365_PROVISIONING_CLIENT_ID!.trim(),
      pemBase64: process.env.M365_PROVISIONING_CERT_PEM_BASE64!.trim(),
    },
    transport,
  })
  return {
    reader: createGraphReader({ transport, token, sharepointHost: SHAREPOINT_HOST }),
    writer: createGraphWriter({ transport, token, sharepointHost: SHAREPOINT_HOST }),
  }
}

export type CreateOutcome =
  | { ok: true; result: ProvisionResult }
  | { ok: false; status: number; error: string }

export function createCampaignInTeams(mbaInput: string, people: string[], actor: string): Promise<CreateOutcome> {
  return setUp(mbaInput, people, actor, "first")
}

/** True when the provisioning app can't read the client site at all (no grant), as opposed to some other refusal. */
async function siteRefused(reader: ReturnType<typeof provisioningClients>["reader"], sitePath: string): Promise<boolean> {
  try {
    await reader.listRootFolders(sitePath)
    return false
  } catch (err) {
    return err instanceof GraphReadError && err.status === 403
  }
}

/** `run`: "first", or "after_grant" (the one run after the Site Grant helper gave write; never grants again). */
async function setUp(mbaInput: string, people: string[], actor: string, run: "first" | "after_grant"): Promise<CreateOutcome> {
  const missing = missingWriteEnv()
  if (missing.length) return { ok: false, status: 503, error: `Writing to Microsoft 365 needs the provisioning certificate. Missing: ${missing.join(", ")}.` }
  if (!(await isMarkerApplied(LINKS_STATUS_MARKER))) return { ok: false, status: 503, error: "Run SQL 0148 and 0149 first." }
  const template = await latestCampaignTemplate()
  if (!template) return { ok: false, status: 503, error: "Run SQL 0148 first." }

  const db = getDb()
  const [master] = await db
    .select({ mba: mediaPlanMasters.mbaNumber, campaignName: mediaPlanMasters.campaignName, code: clients.mbaidentifier })
    .from(mediaPlanMasters)
    .leftJoin(clients, eq(clients.id, mediaPlanMasters.clientId))
    .where(sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${mbaInput})`)
    .limit(1)
  if (!master) return { ok: false, status: 404, error: "Campaign not found." }
  const mba = master.mba
  const code = (master.code ?? "").trim().toLowerCase()
  if (!code) return { ok: false, status: 400, error: "This campaign's client has no client code." }

  const active = isNull(m365Links.archivedAt)
  const [clientLink] = await db.select().from(m365Links).where(and(active, eq(m365Links.recordType, "client"), eq(m365Links.recordKey, code))).limit(1)
  const sitePath = sitePathOf(clientLink?.webUrl)
  if (!clientLink?.teamId || !sitePath) {
    return { ok: false, status: 409, error: "This client isn't linked to its Team yet. Link it on Admin > M365 reconciliation first." }
  }
  const [existing] = await db
    .select()
    .from(m365Links)
    .where(and(active, eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = lower(${mba})`))
    .limit(1)
  if (existing && existing.status === "ready") return { ok: false, status: 409, error: "This campaign is already linked." }
  if (existing && existing.linkedBy !== "created") return { ok: false, status: 409, error: "This campaign already has a link. Unlink it first." }

  const { reader, writer } = provisioningClients()

  let rowId = existing?.id ?? null
  const log = async (action: string, outcome: "success" | "failure" | "skipped", error?: string) => {
    try {
      await db.insert(m365ProvisioningLog).values({ entityType: "campaign", entityId: mba, action, actor, outcome, error: error ?? null })
    } catch (err) {
      console.error("[m365 create] log write failed", err)
    }
  }
  const saveProgress = async (s: CampaignLinkState) => {
    const values = {
      teamId: clientLink.teamId,
      channelId: s.channelId,
      driveId: s.driveId,
      itemId: s.itemId,
      name: s.name,
      webUrl: s.webUrl ?? s.channelWebUrl ?? `${TEAMS_WEB_ORIGIN}/`,
      channelWebUrl: s.channelWebUrl,
      status: "pending",
      lastError: null,
      updatedAt: sql`now()`,
    }
    if (rowId === null) {
      const [row] = await db
        .insert(m365Links)
        .values({ ...values, recordType: "campaign", recordKey: mba, clientCode: code, linkedBy: "created", createdByEmail: actor, updatedAt: undefined })
        .returning({ id: m365Links.id })
      rowId = row.id
    } else {
      await db.update(m365Links).set(values).where(eq(m365Links.id, rowId))
    }
  }

  const existingState: CampaignLinkState | null = existing
    ? { channelId: existing.channelId, channelWebUrl: existing.channelWebUrl, itemId: existing.itemId, driveId: existing.driveId, webUrl: existing.itemId ? existing.webUrl : null, name: existing.name }
    : null

  try {
    const result = await provisionCampaign(
      { mba, campaignName: master.campaignName?.trim() || mba, client: { code, teamId: clientLink.teamId, sitePath }, folders: template.folders, people, existing: existingState },
      {
        writer,
        listChannels: (teamId) => reader.listChannels(teamId),
        saveProgress,
        follow: async (email) => {
          const r = await setCampaignFollow(mba, email, true)
          if (r.status !== "ok") throw new Error(`Added to the Team, but could not follow the campaign in AV (${r.status}).`)
        },
        log,
      },
    )
    if (rowId !== null) await db.update(m365Links).set({ status: "ready", lastError: null, updatedAt: sql`now()` }).where(eq(m365Links.id, rowId))
    await log("campaign_ready", "success", result.peopleFailed.length ? `${result.peopleFailed.length} people not added` : undefined)
    return { ok: true, result }
  } catch (err) {
    const message = err instanceof Error ? err.message : "The set-up failed."
    if (rowId !== null) await db.update(m365Links).set({ status: "failed", lastError: message.slice(0, 1000), updatedAt: sql`now()` }).where(eq(m365Links.id, rowId))
    await log("campaign_failed", "failure", message)
    if (err instanceof ChannelClashError) return { ok: false, status: 409, error: message }
    // No write grant on the client's site yet (a Team AV made, C-816): the Site Grant helper adds it and
    // set-up runs once more, picking up the channel it already made. Without the helper, say so plainly.
    if (err instanceof GraphReadError && err.status === 403) {
      // A read-only grant reads fine and still refuses writes, so the helper checks on any 403 ("already" when it has write).
      const site = clientSitePath(sitePath, code)
      const granted = site && run === "first" ? await grantSiteWrite(site, code, actor) : null
      if (granted === "granted" || granted === "upgraded") {
        await new Promise((r) => setTimeout(r, GRANT_WAIT_MS))
        return setUp(mbaInput, people, actor, "after_grant")
      }
      if (run === "after_grant") return { ok: false, status: 403, error: noSiteAccessText(sitePath, true) }
      if (granted === null && (await siteRefused(reader, sitePath))) return { ok: false, status: 403, error: noSiteAccessText(sitePath) }
    }
    if (rowId === null && /m365_links_active_record_uq|duplicate key/i.test(message)) {
      return { ok: false, status: 409, error: "This campaign is already being set up. Refresh the page." }
    }
    if (err instanceof GraphReadError) return { ok: false, status: err.status === 429 ? 429 : 502, error: message }
    console.error("[m365 create]", err)
    return { ok: false, status: 500, error: message }
  }
}
