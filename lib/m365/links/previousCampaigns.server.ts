/**
 * The zz Previous Campaigns rule (switch m365_previous_campaigns, SQL 0167,
 * provisioning certificate). Luke, Q490 to Q499, 15 Dec 2026:
 *   - Q491: the daily rule moves by itself, for the clients it is turned on
 *     for (m365_previous_campaign_clients; Boss first, Q498).
 *   - A campaign moves when cancelled, or when its published end date is more
 *     than 6 months ago (Q492). Its folder goes into
 *     "zz Previous Campaigns / FY<yy>" by start date (Q493), same name (Q494),
 *     and its channel is archived: read only, posts kept (Q490).
 *   - The app's link follows the folder (Q495); Move back undoes it (Q496)
 *     and the daily rule then leaves that campaign alone.
 *   - Private or shared channels, two channels for one campaign, a name
 *     already taken, no channel: skipped and listed (Q497). A client with no
 *     zz Previous Campaigns channel gets one.
 * Every move is a row in m365_campaign_moves and a line in
 * m365_provisioning_log. Nothing is deleted in Microsoft 365.
 */
import "server-only"

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { m365CampaignMoves, m365Links, m365PreviousCampaignClients, m365ProvisioningLog, mediaPlanMasters, mediaPlanVersions } from "@/db/schema"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { isMarkerApplied } from "@/lib/db/markers"
import { log } from "@/lib/m365/links/campaignFolders.server"
import { missingWriteEnv, provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import {
  archivedDescription,
  australianFy,
  channelsForMba,
  moveReason,
  PREVIOUS_CAMPAIGNS_DESCRIPTION,
  PREVIOUS_CAMPAIGNS_NAME,
  restoredDescription,
  sameName,
  zzRenameDue,
  type MoveReason,
} from "@/lib/m365/links/previousCampaigns"
import { sitePathOf } from "@/lib/m365/links/scan"
import { PREVIOUS_CAMPAIGNS_MARKER } from "@/lib/m365/links/templates.server"
import { isZzName, zzChannelName, type GraphWriter } from "@/lib/m365/links/write"

const DAILY_RULE = "daily rule"
/** Most folders one daily run moves; the rest go the next day (each move is a few Graph calls). */
const DAILY_LIMIT = 20

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
const message = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

export type MoveRow = typeof m365CampaignMoves.$inferSelect
export type Candidate = {
  mba: string
  campaignName: string
  clientCode: string
  reason: MoveReason
  fy: string | null
  teamId: string | null
  channelId: string | null
  itemId: string | null
  sitePath: string | null
  linkReady: boolean
}
export type Skip = { mba: string; clientCode: string; why: string }
/** A campaign whose channel is due its "zz - " name, with the link AV keeps for it. */
export type RenameCandidate = Candidate & { linkId: number; linkName: string; webUrl: string; zzName: string }
export type RunResult = {
  /** Channels given their "zz - " name this run (Q911-913). Teams renames each folder about a minute later. */
  renamed: { mba: string; clientCode: string; from: string; to: string }[]
  moved: { mba: string; clientCode: string; to: string; archived: boolean; error?: string }[]
  skipped: Skip[]
  left: number
}

async function ready(): Promise<Fail | null> {
  if (!(await isMarkerApplied(PREVIOUS_CAMPAIGNS_MARKER))) return fail(503, "Run SQL 0167 first.")
  return null
}

async function writeReady(): Promise<Fail | null> {
  const missing = missingWriteEnv()
  if (missing.length) return fail(503, `Microsoft 365 writes need the provisioning certificate. Missing: ${missing.join(", ")}.`)
  return ready()
}

// ---------------------------------------------------------------- clients

/** Client codes the daily rule acts on, with who turned each on. */
export async function rolloutClients(): Promise<{ code: string; by: string; at: string }[] | null> {
  if (await ready()) return null
  const rows = await getDb()
    .select()
    .from(m365PreviousCampaignClients)
    .where(isNull(m365PreviousCampaignClients.turnedOffAt))
    .orderBy(m365PreviousCampaignClients.clientCode)
  return rows.map((r) => ({ code: r.clientCode, by: r.turnedOnBy, at: r.turnedOnAt }))
}

/** Turns the daily rule on or off for one client. Off keeps the row (turned_off_at). */
export async function setRollout(codeInput: string, on: boolean, actor: string): Promise<{ ok: true } | Fail> {
  const notReady = await ready()
  if (notReady) return notReady
  const code = codeInput.trim().toLowerCase()
  if (!/^[a-z0-9]{2,20}$/.test(code)) return fail(400, "Not a client code.")
  const db = getDb()
  if (on) {
    const [link] = await db
      .select({ id: m365Links.id })
      .from(m365Links)
      .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "client"), eq(m365Links.clientCode, code)))
      .limit(1)
    if (!link) return fail(409, "Link this client to its Team first.")
    await db.insert(m365PreviousCampaignClients).values({ clientCode: code, turnedOnBy: actor }).onConflictDoNothing()
  } else {
    await db
      .update(m365PreviousCampaignClients)
      .set({ turnedOffAt: sql`now()`, turnedOffBy: actor })
      .where(and(eq(m365PreviousCampaignClients.clientCode, code), isNull(m365PreviousCampaignClients.turnedOffAt)))
  }
  return { ok: true }
}

// ---------------------------------------------------------------- reads

type LinkedCampaign = {
  mba: string
  campaignName: string
  clientCode: string
  status: string | null
  publishedStart: string | null
  publishedEnd: string | null
  masterStart: string | null
  teamId: string | null
  channelId: string | null
  itemId: string | null
  webUrl: string
  linkStatus: string
  linkId: number
  linkName: string
}

async function linkedCampaigns(where: { codes?: string[]; mba?: string }): Promise<LinkedCampaign[]> {
  const conditions = [isNull(m365Links.archivedAt), eq(m365Links.recordType, "campaign")]
  if (where.codes) conditions.push(inArray(m365Links.clientCode, where.codes))
  if (where.mba) conditions.push(sql`lower(${m365Links.recordKey}) = lower(${where.mba})`)
  const rows = await getDb()
    .select({
      mba: mediaPlanMasters.mbaNumber,
      campaignName: mediaPlanMasters.campaignName,
      clientCode: m365Links.clientCode,
      status: mediaPlanMasters.campaignStatus,
      publishedStart: mediaPlanVersions.campaignStartDate,
      publishedEnd: mediaPlanVersions.campaignEndDate,
      masterStart: mediaPlanMasters.campaignStartDate,
      teamId: m365Links.teamId,
      channelId: m365Links.channelId,
      itemId: m365Links.itemId,
      webUrl: m365Links.webUrl,
      linkStatus: m365Links.status,
      linkId: m365Links.id,
      linkName: m365Links.name,
    })
    .from(m365Links)
    .innerJoin(mediaPlanMasters, sql`lower(${mediaPlanMasters.mbaNumber}) = lower(${m365Links.recordKey})`)
    .leftJoin(mediaPlanVersions, eq(mediaPlanVersions.id, mediaPlanMasters.publishedVersionId))
    .where(and(...conditions))
  return rows.map((r) => ({ ...r, campaignName: (r.campaignName ?? "").trim() || r.mba, clientCode: r.clientCode ?? "" }))
}

/** The newest move row for each MBA (lower case key). */
async function latestMoves(mbas: string[]): Promise<Map<string, MoveRow>> {
  const out = new Map<string, MoveRow>()
  if (mbas.length === 0) return out
  const lower = [...new Set(mbas.map((m) => m.toLowerCase()))]
  const rows = await getDb()
    .select()
    .from(m365CampaignMoves)
    .where(inArray(sql`lower(${m365CampaignMoves.mbaNumber})`, lower))
    .orderBy(desc(m365CampaignMoves.id))
  for (const r of rows) if (!out.has(r.mbaNumber.toLowerCase())) out.set(r.mbaNumber.toLowerCase(), r)
  return out
}

/** MBAs whose newest move try was refused for a hold (C-831): retrying daily only fails again. */
async function refusedOnHold(mbas: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  if (mbas.length === 0) return out
  const lower = [...new Set(mbas.map((m) => m.toLowerCase()))]
  const rows = await getDb()
    .select({ mba: m365ProvisioningLog.entityId, outcome: m365ProvisioningLog.outcome, error: m365ProvisioningLog.error })
    .from(m365ProvisioningLog)
    .where(and(eq(m365ProvisioningLog.action, "moved_to_previous_campaigns"), inArray(sql`lower(${m365ProvisioningLog.entityId})`, lower)))
    .orderBy(desc(m365ProvisioningLog.id))
  const seen = new Set<string>()
  for (const r of rows) {
    const key = (r.mba ?? "").toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    if (r.outcome === "failure" && r.error === HOLD_REFUSAL) out.add(key)
  }
  return out
}

function toCandidate(c: LinkedCampaign, reason: MoveReason): Candidate {
  return {
    mba: c.mba,
    campaignName: c.campaignName,
    clientCode: c.clientCode,
    reason,
    fy: australianFy(c.publishedStart ?? c.masterStart),
    teamId: c.teamId,
    channelId: c.channelId,
    itemId: c.itemId,
    sitePath: sitePathOf(c.webUrl),
    linkReady: (c.linkStatus ?? "ready") === "ready",
  }
}

/**
 * What the daily rule would move today for these clients, from AV's own
 * records only (no Microsoft calls): campaigns that qualify and have no
 * move yet. `held` lists ones a person moved back, which the rule leaves alone.
 */
export async function dueToMove(codes: string[], today = getMelbourneTodayISO()): Promise<{ due: Candidate[]; held: Skip[] }> {
  const campaigns = codes.length ? await linkedCampaigns({ codes }) : []
  const moves = await latestMoves(campaigns.map((c) => c.mba))
  const onHold = await refusedOnHold(campaigns.map((c) => c.mba))
  const due: Candidate[] = []
  const held: Skip[] = []
  for (const c of campaigns) {
    const mv = moves.get(c.mba.toLowerCase())
    if (mv && !mv.undoneAt) continue
    const reason = moveReason({ status: c.status, publishedEnd: c.publishedEnd }, today)
    if (!reason) continue
    if (onHold.has(c.mba.toLowerCase())) {
      held.push({ mba: c.mba, clientCode: c.clientCode, why: `SharePoint refused the last move (something in the folder is on hold). The daily rule stops trying; move it by hand in SharePoint, then press Move now.` })
      continue
    }
    if (mv?.undoneAt) {
      held.push({ mba: c.mba, clientCode: c.clientCode, why: `Moved back by ${mv.undoneByEmail ?? "a person"} on ${mv.undoneAt.slice(0, 10)}. The daily rule leaves it alone; press Move to move it again.` })
      continue
    }
    due.push(toCandidate(c, reason))
  }
  due.sort((a, b) => a.clientCode.localeCompare(b.clientCode) || a.mba.localeCompare(b.mba))
  return { due, held }
}

/**
 * Campaigns whose channel is due its "zz - " name (3 months after the
 * published end date, Q911-913), from AV's own records: the link's folder
 * name doesn't start with "zz - " yet, and the campaign isn't in zz Previous
 * Campaigns (an archived channel keeps its name, Q511). Moved back campaigns
 * count again. This list is the preview for the catch-up (Q914).
 */
export async function dueToRename(codes: string[], today = getMelbourneTodayISO()): Promise<RenameCandidate[]> {
  const campaigns = codes.length ? await linkedCampaigns({ codes }) : []
  const moves = await latestMoves(campaigns.map((c) => c.mba))
  return campaigns
    .filter((c) => !isZzName(c.linkName) && zzRenameDue({ status: c.status, publishedEnd: c.publishedEnd }, today))
    .filter((c) => {
      const mv = moves.get(c.mba.toLowerCase())
      return !mv || Boolean(mv.undoneAt)
    })
    .map((c) => ({ ...toCandidate(c, "ended"), linkId: c.linkId, linkName: c.linkName, webUrl: c.webUrl, zzName: zzChannelName(c.campaignName, c.mba) }))
    .sort((a, b) => a.clientCode.localeCompare(b.clientCode) || a.mba.localeCompare(b.mba))
}

/** The campaign's current move (not moved back), or null. Undefined before 0167. */
export async function activeMove(mba: string): Promise<MoveRow | null | undefined> {
  if (await ready()) return undefined
  const [row] = await getDb()
    .select()
    .from(m365CampaignMoves)
    .where(and(sql`lower(${m365CampaignMoves.mbaNumber}) = lower(${mba})`, isNull(m365CampaignMoves.undoneAt)))
    .limit(1)
  return row ?? null
}

/** The newest moves, for Admin > M365 reconciliation. */
export async function recentMoves(limit = 100): Promise<MoveRow[] | null> {
  if (await ready()) return null
  return getDb().select().from(m365CampaignMoves).orderBy(desc(m365CampaignMoves.id)).limit(limit)
}

// ---------------------------------------------------------------- writes

type TeamContext = {
  teamId: string
  sitePath: string
  siteId: string
  /** The library's top folder: where every campaign channel's folder lives. */
  rootId: string
  channels: { id: string; displayName: string }[]
  /** Made on first need: the zz Previous Campaigns folder and its FY folders. */
  previousId?: string
  fyIds: Map<string, string>
}

async function teamContext(writer: GraphWriter, reader: ReturnType<typeof provisioningClients>["reader"], teamId: string, sitePath: string): Promise<TeamContext> {
  const [siteId, channels] = await Promise.all([writer.siteId(sitePath), reader.listChannels(teamId)])
  return { teamId, sitePath, siteId, rootId: await writer.rootId(siteId), channels, fyIds: new Map() }
}

/** zz Previous Campaigns (channel and folder) and the FY folder inside it, made if missing. */
async function fyFolder(writer: GraphWriter, ctx: TeamContext, fy: string, clientCode: string, actor: string): Promise<string> {
  const known = ctx.fyIds.get(fy)
  if (known) return known
  if (!ctx.previousId) {
    if (!ctx.channels.some((c) => sameName(c.displayName, PREVIOUS_CAMPAIGNS_NAME))) {
      const made = await writer.createChannel(ctx.teamId, PREVIOUS_CAMPAIGNS_NAME, PREVIOUS_CAMPAIGNS_DESCRIPTION, { hidden: true })
      ctx.channels.push({ id: made.id, displayName: PREVIOUS_CAMPAIGNS_NAME })
      await log(clientCode, actor, "previous_campaigns_channel_made", "success", undefined, "client")
    }
    ctx.previousId = (await writer.ensureFolder(ctx.siteId, "root", PREVIOUS_CAMPAIGNS_NAME)).id
  }
  const id = (await writer.ensureFolder(ctx.siteId, ctx.previousId, fy)).id
  ctx.fyIds.set(fy, id)
  return id
}

type MoveOutcome = { ok: true; to: string; archived: boolean; error?: string } | { ok: false; why: string }

/** Moves one campaign's folder and archives its channel. Never throws for a skip; Graph failures come back as `why`. */
async function moveOne(
  clients: ReturnType<typeof provisioningClients>,
  ctx: TeamContext,
  c: Candidate,
  reason: MoveReason | "person",
  actor: string,
): Promise<MoveOutcome> {
  const { writer } = clients
  if (!c.linkReady || !c.itemId || !c.teamId || !c.sitePath) return { ok: false, why: "Its Teams link isn't ready (set-up not finished)." }
  if (!c.channelId) return { ok: false, why: "No channel is linked, so there is nothing to move." }
  if (!c.fy) return { ok: false, why: "No start date, so AV can't tell which financial year folder." }
  const mine = channelsForMba(ctx.channels, c.mba)
  if (mine.length > 1) return { ok: false, why: `${mine.length} channels end in ${c.mba}. Remove the spare channel by hand first.` }
  // The linked channel and folder must be this campaign's own: a link to the wrong place never moves.
  if (mine.length === 0 || mine[0].id !== c.channelId) return { ok: false, why: `The linked channel isn't the one named for ${c.mba}. Check the campaign's Teams link.` }
  try {
    const channel = await writer.getChannel(c.teamId, c.channelId)
    if (channel.membershipType !== "standard") return { ok: false, why: `It is a ${channel.membershipType || "non-standard"} channel. AV only moves standard channels.` }
    const place = await writer.getItemPlace(ctx.siteId, c.itemId)
    if (channelsForMba([{ displayName: place.name }], c.mba).length !== 1) {
      return { ok: false, why: `The linked folder "${place.name}" isn't named for ${c.mba}. Check the campaign's Teams link.` }
    }
    const fyId = await fyFolder(writer, ctx, c.fy, c.clientCode, actor)
    // Already in the FY folder (someone moved it by hand, or an earlier run moved it and then failed to save):
    // record it and archive the channel. Move back returns it to the library top.
    const inFy = place.parentId === fyId
    if (!inFy && place.parentId !== ctx.rootId) return { ok: false, why: `Its folder "${place.name}" isn't at the top of the library any more. Someone moved it by hand.` }
    const to = `${PREVIOUS_CAMPAIGNS_NAME}/${c.fy}/${place.name}`
    let toWebUrl = place.webUrl
    if (!inFy) {
      const there = await writer.listChildFolderNames(ctx.siteId, fyId)
      if (there.some((n) => sameName(n, place.name))) return { ok: false, why: `A folder called "${place.name}" is already in ${PREVIOUS_CAMPAIGNS_NAME}/${c.fy}.` }
      toWebUrl = (await writer.moveItem(ctx.siteId, c.itemId, fyId)).webUrl || place.webUrl
    }
    const fromParentId = ctx.rootId
    const { teamId, channelId, sitePath, itemId, fy } = { teamId: c.teamId, channelId: c.channelId, sitePath: c.sitePath, itemId: c.itemId, fy: c.fy }
    const db = getDb()
    // The move row and the link's new address are saved together.
    const row = await db.transaction(async (tx) => {
      const [made] = await tx
        .insert(m365CampaignMoves)
        .values({
          mbaNumber: c.mba,
          clientCode: c.clientCode,
          reason,
          teamId,
          channelId,
          sitePath,
          itemId,
          folderName: place.name,
          fy,
          fromParentId,
          toParentId: fyId,
          fromWebUrl: place.webUrl,
          toWebUrl,
          movedBy: actor,
        })
        .returning({ id: m365CampaignMoves.id })
      await tx
        .update(m365Links)
        .set({ webUrl: toWebUrl, updatedAt: sql`now()` })
        .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = lower(${c.mba})`))
      return made
    })
    await log(c.mba, actor, "moved_to_previous_campaigns", "success", `${reason}: ${to}`)
    const archived = channel.isArchived ? { ok: true as const } : await archive(writer, c.teamId, c.channelId, c.fy, c.mba, actor)
    await db
      .update(m365CampaignMoves)
      .set(archived.ok ? { channelArchived: true, lastError: null } : { lastError: archived.error })
      .where(eq(m365CampaignMoves.id, row.id))
    return { ok: true, to, archived: archived.ok, error: archived.ok ? undefined : archived.error }
  } catch (err) {
    const why = plainMoveError(message(err, "Microsoft 365 refused the move."))
    await log(c.mba, actor, "moved_to_previous_campaigns", "failure", why)
    return { ok: false, why }
  }
}

/** `retry`: Microsoft refused or failed this time; the campaign must not move before its rename (Q907 a). */
type RenameOutcome = { ok: true; renamed: boolean; from: string } | { ok: false; why: string; retry?: boolean }

/**
 * Gives one campaign channel its "zz - " name (Q911-913), and keeps AV's copy
 * of the folder's name and address in step. Teams renames the channel's
 * folder by itself about a minute after the channel (C-669), so a channel
 * already renamed only gets its link refreshed: the next run picks up the new
 * folder name. Never throws; Graph failures come back as `why`.
 */
async function renameOne(writer: GraphWriter, ctx: TeamContext, c: RenameCandidate, actor: string): Promise<RenameOutcome> {
  if (!c.linkReady || !c.itemId || !c.teamId) return { ok: false, why: "Its Teams link isn't ready (set-up not finished)." }
  if (!c.channelId) return { ok: false, why: "No channel is linked, so there is nothing to rename." }
  const mine = channelsForMba(ctx.channels, c.mba)
  if (mine.length > 1) return { ok: false, why: `${mine.length} channels end in ${c.mba}. Remove the spare channel by hand first.` }
  if (mine.length === 0 || mine[0].id !== c.channelId) return { ok: false, why: `The linked channel isn't the one named for ${c.mba}. Check the campaign's Teams link.` }
  const from = mine[0].displayName
  try {
    let renamed = false
    if (!isZzName(from)) {
      const channel = await writer.getChannel(c.teamId, c.channelId)
      if (channel.membershipType !== "standard") return { ok: false, why: `It is a ${channel.membershipType || "non-standard"} channel. AV only renames standard channels.` }
      if (channel.isArchived) return { ok: false, why: "Its channel is archived, so Teams won't rename it. Unarchive it in Teams first, or leave it." }
      await writer.renameChannel(c.teamId, c.channelId, c.zzName)
      mine[0].displayName = c.zzName
      renamed = true
      await log(c.mba, actor, "channel_zz_renamed", "success", `${from} -> ${c.zzName}`)
    }
    // Whatever Microsoft shows for the folder now (the old name until Teams catches up).
    const item = await writer.getItem(ctx.siteId, c.itemId)
    if (item.name !== c.linkName || (item.webUrl && item.webUrl !== c.webUrl)) {
      await getDb()
        .update(m365Links)
        .set({ name: item.name, ...(item.webUrl ? { webUrl: item.webUrl } : {}), updatedAt: sql`now()` })
        .where(eq(m365Links.id, c.linkId))
    }
    if (!renamed && !isZzName(item.name)) {
      return { ok: false, why: `The channel is "${from}" but its folder is still "${item.name}". Teams usually renames the folder within a minute; if it stays, rename the folder by hand in SharePoint to match the channel.` }
    }
    return { ok: true, renamed, from }
  } catch (err) {
    const why = message(err, "Microsoft 365 refused the rename.")
    await log(c.mba, actor, "channel_zz_renamed", "failure", why)
    return { ok: false, why, retry: true }
  }
}

/**
 * SharePoint's own words for a folder it won't move because something in it is
 * held (a retention label that makes a file a record, or a hold), put plainly.
 * Seen on BOSS008 (15 Dec).
 */
export function plainMoveError(raw: string): string {
  if (!/accessDenied/i.test(raw) || !/on hold|cancelled by event/i.test(raw)) return raw
  return HOLD_REFUSAL
}
const HOLD_REFUSAL =
  "SharePoint refused to move this folder (it says something in it is on hold or protected, for example a retention label on a file). Nothing was changed: the folder and channel are as they were. Try moving the folder by hand in SharePoint into zz Previous Campaigns / the FY folder: SharePoint shows the reason, and if it moves, press Move now here to record it and archive the channel."

/** Teams archives and unarchives in the background: wait (about 10 seconds at most) until the channel shows the wanted state. */
const WAIT_MS = process.env.NODE_ENV === "test" ? 0 : 2000
async function waitArchived(writer: GraphWriter, teamId: string, channelId: string, want: boolean): Promise<{ isArchived: boolean; description: string }> {
  let ch = await writer.getChannel(teamId, channelId)
  for (let i = 0; i < 5 && ch.isArchived !== want; i++) {
    await new Promise((r) => setTimeout(r, WAIT_MS))
    ch = await writer.getChannel(teamId, channelId)
  }
  return ch
}

/**
 * Notes "Archived to zz Previous Campaigns / FY" in the channel description
 * (an archived channel is read only, so this goes first), then archives it.
 * The name is left alone: Teams renames a channel's folder when the channel
 * is renamed (C-669), which would break the moved folder (Q511).
 */
async function archive(writer: GraphWriter, teamId: string, channelId: string, fy: string, mba: string, actor: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const ch = await writer.getChannel(teamId, channelId)
    if (!ch.isArchived) {
      await writer.setChannelDescription(teamId, channelId, archivedDescription(ch.description, fy)).catch(() => undefined)
      await writer.archiveChannel(teamId, channelId)
      await waitArchived(writer, teamId, channelId, true)
    }
    await log(mba, actor, "channel_archived", "success")
    return { ok: true }
  } catch (err) {
    const error = message(err, "Could not archive the channel.")
    await log(mba, actor, "channel_archived", "failure", error)
    return { ok: false, error: `Folder moved, channel not archived: ${error}` }
  }
}

/**
 * The daily rule: for every client it is turned on for, first gives ended
 * campaigns' channels their "zz - " name (3 months, Q907 a: rename comes
 * first), then moves what is due (6 months or cancelled), at most `limit`
 * renames and `limit` moves a run, and retries any channel archive that
 * failed. A campaign renamed in a run moves on a later run, once Teams has
 * renamed its folder. Pressing Run now again works through a backlog (Q914).
 */
export async function runPreviousCampaigns(actor = DAILY_RULE, limit = DAILY_LIMIT): Promise<RunResult | Fail> {
  const notReady = await writeReady()
  if (notReady) return notReady
  const codes = ((await rolloutClients()) ?? []).map((c) => c.code)
  const { due, held } = await dueToMove(codes)
  const toRename = await dueToRename(codes)
  // Every move whose channel archive failed, for any client (a person's Move included).
  const archiveRetry = await getDb()
    .select()
    .from(m365CampaignMoves)
    .where(and(isNull(m365CampaignMoves.undoneAt), eq(m365CampaignMoves.channelArchived, false)))
  const result: RunResult = { renamed: [], moved: [], skipped: [...held], left: 0 }
  if (due.length === 0 && archiveRetry.length === 0 && toRename.length === 0) return result
  const clients = provisioningClients()
  const db = getDb()
  for (const mv of archiveRetry) {
    const done = await archive(clients.writer, mv.teamId, mv.channelId, mv.fy, mv.mbaNumber, actor)
    await db.update(m365CampaignMoves).set(done.ok ? { channelArchived: true, lastError: null } : { lastError: done.error }).where(eq(m365CampaignMoves.id, mv.id))
  }
  const contexts = new Map<string, TeamContext | Fail>()
  const contextOf = async (c: Candidate): Promise<TeamContext | Fail> => {
    if (!c.teamId || !c.sitePath) return fail(409, "Its Teams link has no Team or site.")
    const key = `${c.teamId}|${c.sitePath}`
    if (!contexts.has(key)) {
      contexts.set(
        key,
        await teamContext(clients.writer, clients.reader, c.teamId, c.sitePath).catch((err: unknown) => fail(err instanceof GraphReadError ? err.status : 502, message(err, "Could not read the Team."))),
      )
    }
    return contexts.get(key)!
  }
  // Renamed this run, past the rename limit, or a rename Microsoft failed: these move on a later run, after
  // their rename (Q907 a). A lasting skip (archived, private, two channels) never holds a move back.
  const renameFirst = new Set<string>()
  let renameLeft = 0
  // Only real renames count toward the limit; a link refresh is one read.
  for (const [i, c] of toRename.entries()) {
    if (result.renamed.length >= limit) {
      renameLeft = toRename.length - i
      for (const rest of toRename.slice(i)) renameFirst.add(rest.mba.toLowerCase())
      break
    }
    const ctx = await contextOf(c)
    if ("ok" in ctx) {
      result.skipped.push({ mba: c.mba, clientCode: c.clientCode, why: ctx.error })
      continue
    }
    const out = await renameOne(clients.writer, ctx, c, actor)
    if (!out.ok) {
      result.skipped.push({ mba: c.mba, clientCode: c.clientCode, why: out.why })
      if (out.retry) renameFirst.add(c.mba.toLowerCase())
    } else if (out.renamed) {
      result.renamed.push({ mba: c.mba, clientCode: c.clientCode, from: out.from, to: c.zzName })
      renameFirst.add(c.mba.toLowerCase())
    }
  }
  // Only real moves count toward the limit: a campaign skipped every day never blocks the rest.
  for (const [i, c] of due.entries()) {
    if (result.moved.length >= limit) {
      result.left = due.length - i
      break
    }
    if (renameFirst.has(c.mba.toLowerCase())) {
      result.skipped.push({ mba: c.mba, clientCode: c.clientCode, why: "Its channel gets its zz name first. It moves on the next run, once Teams has renamed its folder." })
      continue
    }
    const ctx = await contextOf(c)
    if ("ok" in ctx) {
      result.skipped.push({ mba: c.mba, clientCode: c.clientCode, why: ctx.error })
      continue
    }
    const out = await moveOne(clients, ctx, c, c.reason, actor)
    if (out.ok) result.moved.push({ mba: c.mba, clientCode: c.clientCode, to: out.to, archived: out.archived, error: out.error })
    else result.skipped.push({ mba: c.mba, clientCode: c.clientCode, why: out.why })
  }
  result.left += renameLeft
  return result
}

/** A person's Move: one campaign now, whether or not its client is turned on, and even if it was moved back before. */
export async function moveCampaignNow(mbaInput: string, actor: string): Promise<({ ok: true; to: string; archived: boolean; error?: string }) | Fail> {
  const notReady = await writeReady()
  if (notReady) return notReady
  const [c] = await linkedCampaigns({ mba: mbaInput })
  if (!c) return fail(404, "This campaign isn't linked to Teams.")
  if (await activeMove(c.mba)) return fail(409, `Already moved to ${PREVIOUS_CAMPAIGNS_NAME}.`)
  const reason = moveReason({ status: c.status, publishedEnd: c.publishedEnd }, getMelbourneTodayISO())
  const cand = toCandidate(c, reason ?? "cancelled")
  if (!cand.teamId || !cand.sitePath) return fail(409, "Its Teams link has no Team or site.")
  const clients = provisioningClients()
  try {
    const ctx = await teamContext(clients.writer, clients.reader, cand.teamId, cand.sitePath)
    const out = await moveOne(clients, ctx, cand, "person", actor)
    return out.ok ? out : fail(409, out.why)
  } catch (err) {
    return fail(err instanceof GraphReadError && err.status === 429 ? 429 : 502, message(err, "Could not read the Team."))
  }
}

/**
 * Move back (Q496): the folder returns to where it was, the channel is
 * unarchived and the link follows. Refuses when the folder was moved again by
 * hand or a folder of the same name is back at the top (Teams can make an
 * empty one when someone opens the archived channel's Files tab).
 */
export async function moveBack(mbaInput: string, actor: string): Promise<{ ok: true; unarchived: boolean; error?: string } | Fail> {
  const notReady = await writeReady()
  if (notReady) return notReady
  const mv = await activeMove(mbaInput)
  if (!mv) return fail(404, `This campaign isn't in ${PREVIOUS_CAMPAIGNS_NAME}.`)
  const { writer } = provisioningClients()
  try {
    const siteId = await writer.siteId(mv.sitePath)
    const place = await writer.getItemPlace(siteId, mv.itemId)
    let webUrl = place.webUrl || mv.fromWebUrl
    // Already back where it started (an earlier Move back moved it, then the save failed): just finish the save.
    if (place.parentId !== mv.fromParentId) {
      if (place.parentId !== mv.toParentId) return fail(409, `The folder "${place.name}" was moved by hand since. Move it back in SharePoint instead.`)
      const there = await writer.listChildFolderNames(siteId, mv.fromParentId)
      if (there.some((n) => sameName(n, place.name))) {
        return fail(409, `A folder called "${place.name}" is already at the top of the library (Teams may have made an empty one). Delete or rename it by hand, then press Move back again.`)
      }
      webUrl = (await writer.moveItem(siteId, mv.itemId, mv.fromParentId)).webUrl || mv.fromWebUrl
    }
    await getDb().transaction(async (tx) => {
      await tx.update(m365CampaignMoves).set({ undoneAt: sql`now()`, undoneByEmail: actor }).where(eq(m365CampaignMoves.id, mv.id))
      await tx
        .update(m365Links)
        .set({ webUrl, updatedAt: sql`now()` })
        .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "campaign"), sql`lower(${m365Links.recordKey}) = lower(${mv.mbaNumber})`))
    })
    await log(mv.mbaNumber, actor, "moved_back_from_previous_campaigns", "success")
    try {
      // A Move back pressed straight after the move can land before Teams has finished archiving: wait for it first.
      const before = await waitArchived(writer, mv.teamId, mv.channelId, true)
      if (before.isArchived) await writer.unarchiveChannel(mv.teamId, mv.channelId)
      const after = await waitArchived(writer, mv.teamId, mv.channelId, false)
      if (after.isArchived) throw new Error("Teams still shows it archived.")
      const description = restoredDescription(after.description)
      if (description !== after.description.trim()) await writer.setChannelDescription(mv.teamId, mv.channelId, description).catch(() => undefined)
      await log(mv.mbaNumber, actor, "channel_unarchived", "success")
      return { ok: true, unarchived: true }
    } catch (err) {
      const error = message(err, "Could not unarchive the channel.")
      await log(mv.mbaNumber, actor, "channel_unarchived", "failure", error)
      return { ok: true, unarchived: false, error: `Folder moved back. The channel is still archived: ${error} Unarchive it in Teams (Manage team > Channels).` }
    }
  } catch (err) {
    const error = message(err, "Microsoft 365 refused the move back.")
    await log(mv.mbaNumber, actor, "moved_back_from_previous_campaigns", "failure", error)
    return fail(err instanceof GraphReadError && err.status === 429 ? 429 : 502, error)
  }
}
