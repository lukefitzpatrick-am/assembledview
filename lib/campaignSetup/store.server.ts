/**
 * Create campaign (phase A): the campaign shell. Saves the master (status
 * planned, no plan version) with its campaign_setups row, makes the account
 * lead and team followers and seeds the tasks. Quick: never calls Microsoft
 * 365 (the campaign page runs Set up in Teams next).
 *
 * A master with a campaign_setups row and no version is a shell on purpose,
 * not a failed save (C-318). The master is written only through
 * createMediaPlanMasterPostgresFirst; nothing here writes a plan version.
 */
import "server-only"

import { and, desc, eq, inArray, isNull, notExists, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { campaignFollows, campaignSetups, clients, m365Links, mediaPlanMasters, mediaPlanVersions, type CampaignBriefFile } from "@/db/schema"
import { setCampaignFollow } from "@/lib/campaignFollows/store.server"
import { seedShellTasks } from "@/lib/campaignSetup/seedShellTasks"
import { createMediaPlanMasterPostgresFirst } from "@/lib/data/writeMediaPlanMasters"
import { isUniqueViolation } from "@/lib/db/pgError"
import { isMarkerApplied } from "@/lib/db/markers"
import { allocateNextMbaNumber } from "@/lib/mediaplan/allocateNextMbaNumber"
import type { SetupInput } from "@/lib/campaignSetup/validate"

export const SETUP_MARKER = "0150_campaign_setups"
/** 0163: response_due_on may be null. Before it, Create still needs the date. */
export const RESPONSE_DUE_OPTIONAL_MARKER = "0163_campaign_setups_response_due_optional"
/** A second press with the same request id inside this window gets the first result. */
export const REPLAY_WINDOW_MS = 10 * 60 * 1000
const MAX_NUMBER_TRIES = 3

export type ShellCreated = { mba: string; masterId: number; replayed: boolean; tasksMade: number; warnings: string[] }
export type ShellOutcome = { ok: true; value: ShellCreated } | { ok: false; status: number; error: string }

/** Pure: may a stored request be replayed at `nowMs`? */
export function replayable(createdAtIso: string, nowMs: number): boolean {
  const t = Date.parse(createdAtIso)
  return Number.isFinite(t) && nowMs - t <= REPLAY_WINDOW_MS
}

/** Pure: the next number to try after `taken` clashed, from the numbers known plus the taken one. */
export function nextNumberAfterClash(known: readonly string[], taken: string, code: string): string {
  return allocateNextMbaNumber([...known, taken], code)
}

export type ShellDeps = {
  now: () => number
  findByRequest(requestId: string): Promise<{ mba: string; masterId: number; createdAt: string } | null>
  client(clientId: number): Promise<{ name: string; code: string } | null>
  numbersFor(code: string): Promise<string[]>
  insertMaster(args: { mba: string; input: SetupInput; clientName: string }): Promise<number>
  insertSetup(args: { masterId: number; mba: string; input: SetupInput; actor: string }): Promise<void>
  cancelMaster(masterId: number): Promise<void>
  follow(mba: string, email: string): Promise<boolean>
  seedTasks(args: { mba: string; input: SetupInput; actor: string }): Promise<number>
}

/**
 * The order of steps, with storage injected so tests never reach a database.
 * A number clash (23505 on the master) tries the next number, three times at
 * most. If the setup row can't be written the master is set to cancelled
 * (never deleted) and the error returned, so no master is left without its row.
 */
export async function createShellWith(input: SetupInput, actor: string, d: ShellDeps): Promise<ShellOutcome> {
  const prior = await d.findByRequest(input.requestId)
  if (prior) {
    if (!replayable(prior.createdAt, d.now())) return { ok: false, status: 409, error: "This Create screen was already used. Reload it to make another campaign." }
    return { ok: true, value: { mba: prior.mba, masterId: prior.masterId, replayed: true, tasksMade: 0, warnings: [] } }
  }
  const client = await d.client(input.clientId)
  if (!client) return { ok: false, status: 404, error: "Client not found." }
  const code = client.code.trim().toLowerCase()
  if (!code) return { ok: false, status: 400, error: `${client.name} has no client code yet. Add one on the client page first.` }

  const known = await d.numbersFor(code)
  let mba = allocateNextMbaNumber(known, code)
  let masterId: number | null = null
  for (let attempt = 1; attempt <= MAX_NUMBER_TRIES; attempt++) {
    try {
      masterId = await d.insertMaster({ mba, input, clientName: client.name })
      break
    } catch (err) {
      if (!isUniqueViolation(err) || attempt === MAX_NUMBER_TRIES) {
        if (isUniqueViolation(err)) return { ok: false, status: 409, error: "Someone else took the next MBA number at the same time. Try again." }
        throw err
      }
      known.push(mba)
      mba = nextNumberAfterClash(known, mba, code)
    }
  }
  if (masterId === null) return { ok: false, status: 409, error: "Try again." }

  try {
    await d.insertSetup({ masterId, mba, input, actor })
  } catch (err) {
    await d.cancelMaster(masterId).catch((e) => console.error("[campaign setup] cancel after failed setup row", e))
    // A double press that raced past the replay check: hand back the first campaign.
    if (isUniqueViolation(err, "campaign_setups_request_uq")) {
      const first = await d.findByRequest(input.requestId)
      if (first) return { ok: true, value: { mba: first.mba, masterId: first.masterId, replayed: true, tasksMade: 0, warnings: [] } }
    }
    throw err
  }

  const warnings: string[] = []
  const followers = [...new Set([input.accountLead, ...input.team])]
  for (const email of followers) {
    const ok = await d.follow(mba, email).catch(() => false)
    if (!ok) warnings.push(`${email} could not be set to follow the campaign.`)
  }
  let tasksMade = 0
  if (input.makeTasks) {
    try {
      tasksMade = await d.seedTasks({ mba, input, actor })
    } catch (err) {
      console.error("[campaign setup] tasks", err)
      warnings.push("The campaign tasks could not be made. Add them from Tasks.")
    }
  }
  return { ok: true, value: { mba, masterId, replayed: false, tasksMade, warnings } }
}

export async function createCampaignShell(input: SetupInput, actor: string): Promise<ShellOutcome> {
  if (!(await isMarkerApplied(SETUP_MARKER))) return { ok: false, status: 503, error: "Run SQL 0150 first." }
  if (!input.responseDue && !(await isMarkerApplied(RESPONSE_DUE_OPTIONAL_MARKER)))
    return { ok: false, status: 400, error: "Give the response due date. It becomes optional once SQL 0163 is run." }
  const db = getDb()
  return createShellWith(input, actor, {
    now: () => Date.now(),
    async findByRequest(requestId) {
      const [row] = await db
        .select({ mba: campaignSetups.mbaNumber, masterId: campaignSetups.masterId, createdAt: campaignSetups.createdAt })
        .from(campaignSetups)
        .where(eq(campaignSetups.requestId, requestId))
        .limit(1)
      return row ?? null
    },
    async client(clientId) {
      const [row] = await db.select({ name: clients.mpClientName, code: clients.mbaidentifier }).from(clients).where(eq(clients.id, clientId)).limit(1)
      return row ? { name: (row.name ?? "").trim(), code: (row.code ?? "").trim() } : null
    },
    async numbersFor(code) {
      const rows = await db
        .select({ mba: mediaPlanMasters.mbaNumber })
        .from(mediaPlanMasters)
        .where(sql`lower(${mediaPlanMasters.mbaNumber}) like ${`${code.replace(/[%_\\]/g, "\\$&")}%`}`)
      return rows.map((r) => r.mba)
    },
    async insertMaster({ mba, input, clientName }) {
      const { master } = await createMediaPlanMasterPostgresFirst({
        mbaNumber: mba,
        mpClientName: clientName,
        campaignName: input.campaignName,
        campaignStatus: "planned",
        campaignStartDate: input.start,
        campaignEndDate: input.end,
        campaignBudget: input.budget,
        clientId: input.clientId,
      })
      return Number(master.id)
    },
    async insertSetup({ masterId, mba, input, actor }) {
      await db.insert(campaignSetups).values({
        masterId,
        mbaNumber: mba.toLowerCase(),
        requestId: input.requestId,
        accountLeadEmail: input.accountLead,
        teamEmails: input.team,
        responseDueOn: input.responseDue,
        approvalDueOn: input.approvalDue,
        howBriefed: input.howBriefed,
        teamsSkippedReason: input.teamsSkippedReason,
        createdByEmail: actor,
      })
    },
    async cancelMaster(masterId) {
      await db.update(mediaPlanMasters).set({ campaignStatus: "cancelled" }).where(eq(mediaPlanMasters.id, masterId))
    },
    async follow(mba, email) {
      const r = await setCampaignFollow(mba, email, true)
      return r.status === "ok"
    },
    async seedTasks({ mba, input, actor }) {
      return seedShellTasks({ mba, clientId: input.clientId, start: input.start, end: input.end, responseDue: input.responseDue, responseType: input.responseType, actorEmail: actor })
    },
  })
}

export type ShellRow = {
  masterId: number
  mba: string
  clientId: number | null
  clientName: string
  campaignName: string
  status: string
  start: string | null
  end: string | null
  budgetCents: number | null
  accountLead: string
  team: string[]
  /** "" when none was given (0163). */
  responseDue: string
  approvalDue: string | null
  howBriefed: string | null
  teamsSkippedReason: string | null
  briefFiles: CampaignBriefFile[]
  createdAt: string
  createdBy: string
  hasVersion: boolean
  clientCode: string
}

const shellSelect = {
  masterId: mediaPlanMasters.id,
  mba: mediaPlanMasters.mbaNumber,
  clientId: mediaPlanMasters.clientId,
  clientName: mediaPlanMasters.mpClientName,
  campaignName: mediaPlanMasters.campaignName,
  status: mediaPlanMasters.campaignStatus,
  start: mediaPlanMasters.campaignStartDate,
  end: mediaPlanMasters.campaignEndDate,
  budgetCents: mediaPlanMasters.campaignBudgetCents,
  accountLead: campaignSetups.accountLeadEmail,
  team: campaignSetups.teamEmails,
  responseDue: campaignSetups.responseDueOn,
  approvalDue: campaignSetups.approvalDueOn,
  howBriefed: campaignSetups.howBriefed,
  teamsSkippedReason: campaignSetups.teamsSkippedReason,
  briefFiles: campaignSetups.briefFiles,
  createdAt: campaignSetups.createdAt,
  createdBy: campaignSetups.createdByEmail,
  clientCode: clients.mbaidentifier,
}

const noVersion = () =>
  notExists(getDb().select({ one: sql`1` }).from(mediaPlanVersions).where(eq(mediaPlanVersions.masterId, mediaPlanMasters.id)))

function shape(r: Record<string, unknown>, hasVersion: boolean): ShellRow {
  return {
    masterId: Number(r.masterId),
    mba: String(r.mba),
    clientId: r.clientId == null ? null : Number(r.clientId),
    clientName: String(r.clientName ?? ""),
    campaignName: String(r.campaignName ?? "") || String(r.mba),
    status: String(r.status ?? "planned"),
    start: (r.start as string | null) ?? null,
    end: (r.end as string | null) ?? null,
    budgetCents: r.budgetCents == null ? null : Number(r.budgetCents),
    accountLead: String(r.accountLead),
    team: (r.team as string[]) ?? [],
    responseDue: r.responseDue == null ? "" : String(r.responseDue),
    approvalDue: (r.approvalDue as string | null) ?? null,
    howBriefed: (r.howBriefed as string | null) ?? null,
    teamsSkippedReason: (r.teamsSkippedReason as string | null) ?? null,
    briefFiles: (r.briefFiles as CampaignBriefFile[]) ?? [],
    createdAt: String(r.createdAt),
    createdBy: String(r.createdBy),
    hasVersion,
    clientCode: String(r.clientCode ?? "").trim().toLowerCase(),
  }
}

/** Shells: masters with a setup row and no plan version yet (the Campaigns list and home read these). Null before 0150. */
export async function listShells(): Promise<ShellRow[] | null> {
  if (!(await isMarkerApplied(SETUP_MARKER))) return null
  const rows = await getDb()
    .select(shellSelect)
    .from(campaignSetups)
    .innerJoin(mediaPlanMasters, eq(mediaPlanMasters.id, campaignSetups.masterId))
    .leftJoin(clients, eq(clients.id, mediaPlanMasters.clientId))
    .where(and(isNull(campaignSetups.archivedAt), noVersion()))
    .orderBy(desc(campaignSetups.createdAt))
    .limit(500)
  return rows.map((r) => shape(r, false))
}

/** One campaign made by Create campaign, by MBA, with or without a version. Null when there is no setup row (or before 0150). */
export async function getShell(mbaInput: string): Promise<ShellRow | null> {
  if (!(await isMarkerApplied(SETUP_MARKER))) return null
  const db = getDb()
  const [row] = await db
    .select(shellSelect)
    .from(campaignSetups)
    .innerJoin(mediaPlanMasters, eq(mediaPlanMasters.id, campaignSetups.masterId))
    .leftJoin(clients, eq(clients.id, mediaPlanMasters.clientId))
    .where(and(isNull(campaignSetups.archivedAt), eq(campaignSetups.mbaNumber, mbaInput.trim().toLowerCase())))
    .limit(1)
  if (!row) return null
  const [v] = await db.select({ id: mediaPlanVersions.id }).from(mediaPlanVersions).where(eq(mediaPlanVersions.masterId, row.masterId)).limit(1)
  return shape(row, Boolean(v))
}

/** True when this MBA is a shell with no version: the edit page sends it to the campaign page. Cheap; false before 0150. */
export async function isShellWithoutVersion(mbaInput: string): Promise<boolean> {
  const s = await getShell(mbaInput).catch(() => null)
  return Boolean(s && !s.hasVersion)
}

/** Edits a shell's dates (before its plan exists). Task dates don't move. */
export async function updateShellDates(mba: string, start: string, end: string): Promise<boolean> {
  const s = await getShell(mba)
  if (!s || s.hasVersion) return false
  await getDb().update(mediaPlanMasters).set({ campaignStartDate: start, campaignEndDate: end }).where(eq(mediaPlanMasters.id, s.masterId))
  return true
}

/**
 * Changes a shell's brief file list under a row lock, so two tabs (or a filing
 * run and an upload) never save over each other. `fn` gets the current list and
 * returns the new list (or null to leave it) and a result. Null when no shell.
 */
export async function mutateBriefFiles<T>(
  mba: string,
  fn: (files: CampaignBriefFile[]) => { files: CampaignBriefFile[] | null; result: T },
): Promise<{ result: T } | null> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .select({ id: campaignSetups.id, briefFiles: campaignSetups.briefFiles })
      .from(campaignSetups)
      .where(and(isNull(campaignSetups.archivedAt), eq(campaignSetups.mbaNumber, mba.trim().toLowerCase())))
      .limit(1)
      .for("update")
    if (!row) return null
    const out = fn(Array.isArray(row.briefFiles) ? (row.briefFiles as CampaignBriefFile[]).map((f) => ({ ...f })) : [])
    if (out.files) await tx.update(campaignSetups).set({ briefFiles: out.files }).where(eq(campaignSetups.id, row.id))
    return { result: out.result }
  })
}

/** People who followed this client's last three campaigns (the Create screen's "Suggested" chips; never pre-picked). */
export async function suggestedTeam(clientId: number): Promise<string[]> {
  const db = getDb()
  const last = await db
    .select({ mba: mediaPlanMasters.mbaNumber })
    .from(mediaPlanMasters)
    .where(eq(mediaPlanMasters.clientId, clientId))
    .orderBy(desc(mediaPlanMasters.id))
    .limit(3)
  if (last.length === 0) return []
  const rows = await db
    .selectDistinct({ email: campaignFollows.email })
    .from(campaignFollows)
    .where(inArray(campaignFollows.mbaNumber, last.map((l) => l.mba)))
    .orderBy(campaignFollows.email)
    .limit(20)
  return rows.map((r) => r.email)
}

/** Client link state for the Create screen's Teams tick. */
export async function clientTeamsState(clientId: number): Promise<{ code: string; linked: boolean; name: string }> {
  const db = getDb()
  const [c] = await db.select({ code: clients.mbaidentifier, name: clients.mpClientName }).from(clients).where(eq(clients.id, clientId)).limit(1)
  const code = (c?.code ?? "").trim().toLowerCase()
  if (!code) return { code: "", linked: false, name: (c?.name ?? "").trim() }
  const [l] = await db
    .select({ id: m365Links.id })
    .from(m365Links)
    .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "client"), eq(m365Links.recordKey, code)))
    .limit(1)
  return { code, linked: Boolean(l), name: (c?.name ?? "").trim() }
}


/** Q332: the client's campaigns still running or to come, so a re-brief can go on the same MBA instead. */
export async function clientOpenCampaigns(clientId: number, today: string): Promise<{ mba: string; name: string; start: string | null; end: string | null; status: string }[]> {
  const rows = await getDb()
    .select({
      mba: mediaPlanMasters.mbaNumber,
      name: mediaPlanMasters.campaignName,
      start: mediaPlanMasters.campaignStartDate,
      end: mediaPlanMasters.campaignEndDate,
      status: mediaPlanMasters.campaignStatus,
    })
    .from(mediaPlanMasters)
    .where(
      and(
        eq(mediaPlanMasters.clientId, clientId),
        sql`coalesce(lower(${mediaPlanMasters.campaignStatus}), '') not in ('cancelled', 'completed')`,
        sql`(${mediaPlanMasters.campaignEndDate} is null or ${mediaPlanMasters.campaignEndDate} >= ${today})`,
      ),
    )
    .orderBy(desc(mediaPlanMasters.campaignStartDate))
    .limit(10)
  return rows.map((r) => ({ mba: r.mba, name: (r.name ?? "").trim() || r.mba, start: r.start, end: r.end, status: (r.status ?? "").toLowerCase() }))
}
