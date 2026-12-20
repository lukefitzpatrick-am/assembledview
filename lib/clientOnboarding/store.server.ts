/**
 * Client set-up and onboarding store (CC1, SQL 0168). The only reader and
 * writer of client_setups, client_onboarding_template_items and
 * client_onboarding_items. Admin routes call it; it does no auth itself.
 * Before 0168 runs, reads return null and writes refuse with "Run SQL 0168 first."
 */
import "server-only"

import { and, asc, eq, isNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import {
  clientFeeRates,
  clientNotes,
  clientOnboardingItems,
  clientOnboardingTemplateItems,
  clients,
  clientSetups,
  m365Links,
  m365ProvisioningLog,
  mediaPlanMasters,
  siteWatchSites,
} from "@/db/schema"
import { isMarkerApplied } from "@/lib/db/markers"
import { contractEvidence } from "@/lib/clientOnboarding/contracts.server"
import { getOpportunity, linkOpportunityClient, opportunityLink } from "@/lib/newBusiness/store.server"
import { getMelbourneTodayISO, BUSINESS_TZ } from "@/lib/dates/melbourne"
import { createClientPostgresFirst } from "@/lib/data/writeClients"

import { buildOnboardingView, CLOSE_ITEM_KEY, itemChangeProblem, type ItemState, type OnboardingView, type SetupStatus, type StoredItem } from "./rules"
import { isAutoRule, isTemplate, type AutoRule, type OnboardingTemplate, type Required, type TemplateItem } from "./template"

export const ONBOARDING_MARKER = "0168_client_onboarding"
const NOT_READY = "Run SQL 0168 first."

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

export type ClientSetup = {
  clientId: number
  status: SetupStatus
  template: OnboardingTemplate
  startDate: string
  leadEmail: string | null
  opportunityId: number | null
  startedBy: string
  startedAt: string
  closedBy: string | null
  closedAt: string | null
}

const ready = () => isMarkerApplied(ONBOARDING_MARKER)

/** Set-up status by client id, for the client hub chip and filter. Null before 0168. */
export async function setupStatusesByClientId(): Promise<Record<number, SetupStatus> | null> {
  if (!(await ready())) return null
  const rows = await getDb().select({ clientId: clientSetups.clientId, status: clientSetups.status }).from(clientSetups)
  return Object.fromEntries(rows.map((r) => [r.clientId, r.status as SetupStatus]))
}

/** The template's active items in order. */
export async function templateItems(template: OnboardingTemplate, includeOff = false): Promise<(TemplateItem & { id: number; active: boolean })[]> {
  const rows = await getDb()
    .select()
    .from(clientOnboardingTemplateItems)
    .where(includeOff ? eq(clientOnboardingTemplateItems.template, template) : and(eq(clientOnboardingTemplateItems.template, template), eq(clientOnboardingTemplateItems.active, true)))
    .orderBy(asc(clientOnboardingTemplateItems.phase), asc(clientOnboardingTemplateItems.sort), asc(clientOnboardingTemplateItems.id))
  return rows.map((r) => ({
    id: r.id,
    template,
    key: r.itemKey,
    phase: r.phase,
    label: r.label,
    ownerRole: r.ownerRole,
    how: r.how,
    dueDay: r.dueDay,
    required: r.required as Required,
    auto: isAutoRule(r.autoRule) ? r.autoRule : null,
    sort: r.sort,
    active: r.active,
  }))
}

async function readSetup(clientId: number): Promise<ClientSetup | null> {
  const [r] = await getDb().select().from(clientSetups).where(eq(clientSetups.clientId, clientId)).limit(1)
  if (!r) return null
  return {
    clientId: r.clientId,
    status: r.status as SetupStatus,
    template: isTemplate(r.template) ? r.template : "full",
    startDate: r.startDate,
    leadEmail: r.leadEmail,
    opportunityId: r.opportunityId,
    startedBy: r.startedBy,
    startedAt: r.startedAt,
    closedBy: r.closedBy,
    closedAt: r.closedAt,
  }
}

/** Which auto rules AV can see evidence for. A failed or missing read is "not seen", never an error. */
async function evidenceFor(clientId: number, startDate: string): Promise<Set<AutoRule>> {
  const db = getDb()
  const seen = new Set<AutoRule>()
  const check = async (rule: AutoRule, read: () => Promise<boolean>) => {
    try {
      if (await read()) seen.add(rule)
    } catch (err) {
      console.error(`[client-onboarding] evidence ${rule} read failed`, err)
    }
  }
  const [c] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1)
  if (!c) return seen
  const filled = (v: unknown) => typeof v === "string" && v.trim() !== ""
  const positive = (v: unknown) => Number(v) > 0
  if (filled(c.legalbusinessname) && filled(c.abn) && filled(c.streetaddress) && filled(c.keyemail)) seen.add("details")
  if (positive(c.monthlyretainer)) seen.add("retainer")
  if (filled(c.clientBrain)) seen.add("brain")
  // Commission retained ticks are not evidence: the add-client form ticks all ten by default.
  const anyFee = Object.entries(c).some(([k, v]) => /^fee[a-z]+$/.test(k) && positive(v))
  const code = (c.mbaidentifier ?? "").trim().toLowerCase()
  await Promise.all([
    check("fees", async () => anyFee || (await db.select({ id: clientFeeRates.id }).from(clientFeeRates).where(eq(clientFeeRates.clientId, clientId)).limit(1)).length > 0),
    check("team", async () =>
      code !== "" &&
      (await db
        .select({ id: m365Links.id })
        .from(m365Links)
        .where(and(eq(m365Links.recordType, "client"), eq(m365Links.clientCode, code), isNull(m365Links.archivedAt)))
        .limit(1)).length > 0,
    ),
    check("meeting", async () =>
      (await db
        .select({ id: clientNotes.id })
        .from(clientNotes)
        .where(and(eq(clientNotes.clientId, clientId), eq(clientNotes.isInternal, false), sql`(${clientNotes.meetingDate} AT TIME ZONE ${BUSINESS_TZ})::date >= ${startDate}::date`))
        .limit(1)).length > 0,
    ),
    contractEvidence(clientId)
      .then((c) => {
        if (c.made) seen.add("contract_made")
        if (c.signed) seen.add("contract_signed")
      })
      .catch((err) => console.error("[client-onboarding] evidence contract read failed", err)),
    check("pitch", async () =>
      code !== "" &&
      (await db
        .select({ id: m365ProvisioningLog.id })
        .from(m365ProvisioningLog)
        .where(and(eq(m365ProvisioningLog.entityType, "client"), eq(m365ProvisioningLog.entityId, code), eq(m365ProvisioningLog.action, "pitch_files_copied"), eq(m365ProvisioningLog.outcome, "success")))
        .limit(1)).length > 0,
    ),
    check("campaign", async () => (await db.select({ id: mediaPlanMasters.id }).from(mediaPlanMasters).where(eq(mediaPlanMasters.clientId, clientId)).limit(1)).length > 0),
    check("roz", async () =>
      (await db.select({ id: siteWatchSites.id }).from(siteWatchSites).where(and(eq(siteWatchSites.clientId, clientId), eq(siteWatchSites.enabled, true))).limit(1)).length > 0,
    ),
  ])
  return seen
}

export type OnboardingRead = {
  setup: ClientSetup | null
  view: OnboardingView | null
  /** CC2: the won opportunity the set-up came from, for the link back. */
  opportunity: { id: number; name: string } | null
}

/** The client's set-up and its checklist view. Null before 0168. */
export async function readOnboarding(clientId: number, today = getMelbourneTodayISO()): Promise<OnboardingRead | null> {
  if (!(await ready())) return null
  const setup = await readSetup(clientId)
  if (!setup) return { setup: null, view: null, opportunity: null }
  const [items, stored, evidence, opportunity] = await Promise.all([
    templateItems(setup.template),
    getDb().select().from(clientOnboardingItems).where(eq(clientOnboardingItems.clientId, clientId)),
    evidenceFor(clientId, setup.startDate),
    setup.opportunityId ? opportunityLink(getDb(), setup.opportunityId) : null,
  ])
  const view = buildOnboardingView({
    template: setup.template,
    startDate: setup.startDate,
    leadEmail: setup.leadEmail,
    items,
    stored: stored.map(
      (s): StoredItem => ({
        key: s.itemKey,
        state: s.state as ItemState,
        note: s.note,
        ownerEmail: s.ownerEmail,
        waitingSince: s.waitingSince,
        doneBy: s.doneBy,
        doneAt: s.doneAt,
      }),
    ),
    evidence,
    today,
  })
  return { setup, view, opportunity }
}

/** Start onboarding for a client that exists. One set-up per client, ever (archive keeps the row). */
export async function startSetup(input: {
  clientId: number
  template: OnboardingTemplate
  leadEmail: string | null
  actor: string
  opportunityId?: number | null
}): Promise<{ ok: true; setup: ClientSetup } | Fail> {
  if (!(await ready())) return fail(503, NOT_READY)
  const db = getDb()
  const [client] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, input.clientId)).limit(1)
  if (!client) return fail(404, "Client not found.")
  const inserted = await db
    .insert(clientSetups)
    .values({
      clientId: input.clientId,
      template: input.template,
      startDate: getMelbourneTodayISO(),
      leadEmail: input.leadEmail,
      opportunityId: input.opportunityId ?? null,
      startedBy: input.actor,
      updatedBy: input.actor,
    })
    .onConflictDoNothing()
    .returning({ clientId: clientSetups.clientId })
  if (inserted.length === 0) return fail(409, "This client already has a set-up.")
  return { ok: true, setup: (await readSetup(input.clientId))! }
}

/**
 * Start set-up for a new client: saves the client with only its name and code
 * (the add-client rules check the code), then the set-up row.
 * shortcut: two writes, not one transaction; if the second fails the client
 * exists without a set-up and its Onboarding tab offers Start onboarding.
 */
export async function createClientAndStart(input: {
  name: string
  code: string
  template: OnboardingTemplate
  leadEmail: string | null
  actor: string
  opportunityId?: number | null
}): Promise<{ ok: true; clientId: number; slug: string | null } | Fail> {
  if (!(await ready())) return fail(503, NOT_READY)
  const { row } = await createClientPostgresFirst({ mp_client_name: input.name, mbaidentifier: input.code })
  const clientId = Number(row.id)
  const started = await startSetup({
    clientId,
    template: input.template,
    leadEmail: input.leadEmail,
    actor: input.actor,
    opportunityId: input.opportunityId ?? null,
  })
  if (!started.ok) return started
  return { ok: true, clientId, slug: typeof row.slug === "string" ? row.slug : null }
}

/** A person changes one item: state, note, owner. */
export async function saveItem(input: {
  clientId: number
  key: string
  state: ItemState
  note: string | null
  ownerEmail: string | null
  actor: string
}): Promise<{ ok: true } | Fail> {
  if (!(await ready())) return fail(503, NOT_READY)
  const setup = await readSetup(input.clientId)
  if (!setup) return fail(404, "This client has no set-up.")
  if (setup.status !== "setting_up") return fail(409, "Onboarding is closed or archived.")
  const known = (await templateItems(setup.template)).some((t) => t.key === input.key)
  if (!known) return fail(400, "Unknown item.")
  const problem = itemChangeProblem(input.state, input.note)
  if (problem) return fail(400, problem)
  const today = getMelbourneTodayISO()
  const now = new Date().toISOString()
  await getDb()
    .insert(clientOnboardingItems)
    .values({
      clientId: input.clientId,
      itemKey: input.key,
      state: input.state,
      note: input.note,
      ownerEmail: input.ownerEmail,
      waitingSince: input.state === "waiting" ? today : null,
      doneBy: input.state === "done" ? input.actor : null,
      doneAt: input.state === "done" ? now : null,
      updatedBy: input.actor,
    })
    .onConflictDoUpdate({
      target: [clientOnboardingItems.clientId, clientOnboardingItems.itemKey],
      set: {
        state: input.state,
        note: input.note,
        ownerEmail: input.ownerEmail,
        // Keep the first date we asked while it stays waiting on the client.
        waitingSince: input.state === "waiting" ? sql`coalesce(${clientOnboardingItems.waitingSince}, ${today}::date)` : null,
        doneBy: input.state === "done" ? sql`coalesce(${clientOnboardingItems.doneBy}, ${input.actor})` : null,
        doneAt: input.state === "done" ? sql`coalesce(${clientOnboardingItems.doneAt}, ${now}::timestamptz)` : null,
        updatedBy: input.actor,
        updatedAt: now,
      },
    })
  return { ok: true }
}

/**
 * Close onboarding (every R and D30 item done or not needed), archive the
 * set-up, or reopen it. Closing needs the Day 30 sign-off by an admin.
 */
export async function setSetupStatus(input: { clientId: number; to: SetupStatus; actor: string }): Promise<{ ok: true } | Fail> {
  if (!(await ready())) return fail(503, NOT_READY)
  const current = await readOnboarding(input.clientId)
  if (!current?.setup || !current.view) return fail(404, "This client has no set-up.")
  if (current.setup.status === input.to) return fail(409, "It is already in that state.")
  if (input.to === "active") {
    if (current.setup.status !== "setting_up") return fail(409, "Reopen onboarding first.")
    if (current.view.closeLeft.length > 0) return fail(409, `${current.view.closeLeft.length} items are still open.`)
    const closeItem = await saveItem({ clientId: input.clientId, key: CLOSE_ITEM_KEY, state: "done", note: null, ownerEmail: null, actor: input.actor })
    if (!closeItem.ok && closeItem.status !== 400) return closeItem
  }
  const now = new Date().toISOString()
  await getDb()
    .update(clientSetups)
    .set({
      status: input.to,
      closedBy: input.to === "setting_up" ? null : input.actor,
      closedAt: input.to === "setting_up" ? null : now,
      updatedBy: input.actor,
      updatedAt: now,
    })
    .where(eq(clientSetups.clientId, input.clientId))
  return { ok: true }
}

export type TemplateItemInput = {
  template: OnboardingTemplate
  key: string
  phase: number
  label: string
  ownerRole: string
  how: string
  dueDay: number
  required: Required
  sort: number
  active: boolean
}

/** Admin > Onboarding checklist: add (isNew) or change one item. Auto rules are fixed by the code, so they are kept. */
export async function saveTemplateItem(input: TemplateItemInput, actor: string, isNew: boolean): Promise<{ ok: true } | Fail> {
  if (!(await ready())) return fail(503, NOT_READY)
  if (isNew && (await templateItems(input.template, true)).some((t) => t.key === input.key)) {
    return fail(409, `${input.key} is already on this checklist.`)
  }
  const now = new Date().toISOString()
  await getDb()
    .insert(clientOnboardingTemplateItems)
    .values({ ...input, itemKey: input.key, updatedBy: actor })
    .onConflictDoUpdate({
      target: [clientOnboardingTemplateItems.template, clientOnboardingTemplateItems.itemKey],
      set: {
        phase: input.phase,
        label: input.label,
        ownerRole: input.ownerRole,
        how: input.how,
        dueDay: input.dueDay,
        required: input.required,
        sort: input.sort,
        active: input.active,
        updatedBy: actor,
        updatedAt: now,
      },
    })
  return { ok: true }
}

/** CC2: the client set up from this won opportunity, or null (also null before 0168). */
export async function setupForOpportunity(
  opportunityId: number,
): Promise<{ clientId: number; name: string; slug: string | null; status: SetupStatus } | null> {
  if (!(await ready())) return null
  const [r] = await getDb()
    .select({ clientId: clientSetups.clientId, status: clientSetups.status, name: clients.mpClientName, slug: clients.slug })
    .from(clientSetups)
    .innerJoin(clients, eq(clients.id, clientSetups.clientId))
    .where(eq(clientSetups.opportunityId, opportunityId))
    .limit(1)
  return r ? { clientId: r.clientId, name: r.name ?? "", slug: r.slug, status: r.status as SetupStatus } : null
}

/**
 * CC2 (Q530, Q534): a won opportunity for a prospect becomes a client being set
 * up. The set-up keeps the opportunity id and the opportunity gets the client,
 * so each links to the other. Only a won, unarchived opportunity with no client
 * and no set-up yet.
 */
export async function setupFromOpportunity(input: {
  opportunityId: number
  name: string
  code: string
  template: OnboardingTemplate
  leadEmail: string | null
  actor: string
}): Promise<{ ok: true; clientId: number; slug: string | null } | Fail> {
  if (!(await ready())) return fail(503, NOT_READY)
  const db = getDb()
  // One press per opportunity at a time: the lock is held until this transaction ends, while the client is saved on other connections.
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('cc2-opportunity-client'), ${input.opportunityId}::int)`)
    const found = await getOpportunity(db, input.opportunityId)
    if (!found) return fail(404, "Opportunity not found.")
    if (found.row.stage !== "won") return fail(409, "Mark the opportunity Won first.")
    if (found.row.clientId) return fail(409, "This opportunity is already for a client.")
    if (await setupForOpportunity(input.opportunityId)) return fail(409, "A client is already being set up from this opportunity.")
    const out = await createClientAndStart({ ...input, opportunityId: input.opportunityId })
    if (!out.ok) return out
    // A third write (C-709): if it does not link, the set-up still links back through client_setups.opportunity_id.
    if (!(await linkOpportunityClient(db, input.opportunityId, out.clientId)))
      console.error("[clientOnboarding] opportunity not linked to its client", input.opportunityId)
    return out
  })
}
