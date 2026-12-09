/**
 * Postgres-authoritative client writes.
 * The Postgres insert or update is the whole function.
 */
import "server-only"

import { eq, sql } from "drizzle-orm"
import { getDb, schema } from "@/db"
import { invalidateClientsCache } from "@/lib/cache/clientsCache"
import { newMbaIdentifierProblem } from "@/lib/clients/mbaIdentifierRule"
import { slugifyClientNameForUrl } from "@/lib/clients/slug"
import { invalidateCachedClients } from "@/lib/finance/xanoReferenceCache"
import { mapClientRowFromPostgres } from "@/lib/data/readClients"
import { isFeatureOn } from "@/lib/features/server"
import { CHANNEL_CLIENT_FEE_FIELDS, LEGACY_CLIENT_FEE_FIELDS } from "@/lib/finance/clientFeeChannels"

type ClientInsertKey = keyof typeof schema.clients.$inferInsert

/** Fee column names are the same in snake case and in the drizzle mirror. */
function feeColumns<K extends string & ClientInsertKey>(fields: readonly K[]): Record<K, K> {
  return Object.fromEntries(fields.map((f) => [f, f])) as Record<K, K>
}

/** Columns clients writes may set (API snake_case → drizzle). */
const WRITABLE_SNAKE_TO_CAMEL: Record<string, ClientInsertKey> = {
  mp_client_name: "mpClientName",
  clientcategory: "clientcategory",
  abn: "abn",
  mbaidentifier: "mbaidentifier",
  legalbusinessname: "legalbusinessname",
  streetaddress: "streetaddress",
  suburb: "suburb",
  state_dropdown: "stateDropdown",
  postcode: "postcode",
  keyfirstname: "keyfirstname",
  keylastname: "keylastname",
  keyphone: "keyphone",
  keyemail: "keyemail",
  billingfirstname: "billingfirstname",
  billinglastname: "billinglastname",
  billingphone: "billingphone",
  billingemail: "billingemail",
  monthlyretainer: "monthlyretainer",
  organicsocial: "organicsocial",
  // Last month the media retainer bills, stored as YYYY-MM-01. An explicit null or "" clears it.
  retainer_end_month: "retainerEndMonth",
  television_checkbox: "televisionCheckbox",
  radio_checkbox: "radioCheckbox",
  newspapers_checkbox: "newspapersCheckbox",
  magazines_checkbox: "magazinesCheckbox",
  ooh_checkbox: "oohCheckbox",
  cinema_checkbox: "cinemaCheckbox",
  digitaldisplay_checkbox: "digitaldisplayCheckbox",
  digitalaudio_checkbox: "digitalaudioCheckbox",
  digitalvideo_checkbox: "digitalvideoCheckbox",
  bvod_checkbox: "bvodCheckbox",
  // The 8 original fee columns (CLIENT_FEE_CHANNELS, B22). Snake and drizzle names match.
  ...feeColumns(LEGACY_CLIENT_FEE_FIELDS),
  // The 12 from 0113 (B22). Switch on only; an explicit null clears them (CHANNEL_FEE_COLUMNS).
  ...feeColumns(CHANNEL_CLIENT_FEE_FIELDS),
  adservvideo: "adservvideo",
  adservimp: "adservimp",
  adservdisplay: "adservdisplay",
  adservaudio: "adservaudio",
  idgoogleads: "idgoogleads",
  idmeta: "idmeta",
  idcm360: "idcm360",
  iddv360: "iddv360",
  idtiktok: "idtiktok",
  idlinkedin: "idlinkedin",
  idpinterest: "idpinterest",
  idquantcast: "idquantcast",
  idtaboola: "idtaboola",
  idsnapchat: "idsnapchat",
  idbing: "idbing",
  idvistar: "idvistar",
  idga4: "idga4",
  idmerchantcentre: "idmerchantcentre",
  idshopify: "idshopify",
  payment_days: "paymentDays",
  payment_terms: "paymentTerms",
  brand_colour: "brandColour",
  client_logo: "clientLogo",
  website: "website",
  facebook_url: "facebookUrl",
  instagram_url: "instagramUrl",
  linkedin_url: "linkedinUrl",
  tiktok_url: "tiktokUrl",
  client_brain: "clientBrain",
  client_brain_updated_at: "clientBrainUpdatedAt",
  slug: "slug",
  sharepoint_site_url: "sharepointSiteUrl",
  teams_group_id: "teamsGroupId",
  m365_is_anchor: "m365IsAnchor",
  // 0112: "Test or internal client" (admin client form). The PUT/PATCH route is admin only.
  is_test_client: "isTestClient",
}

/**
 * The 12 channel fee columns from 0113 (B22). Written only with the switch
 * channel_client_fees on (B22fix R2). An explicit null clears them (decision
 * B22 Q2): blank is 0%, or the Content Creator rate for Influencers. Every
 * other column still drops null and "".
 */
const CHANNEL_FEE_COLUMNS: ReadonlySet<string> = new Set(CHANNEL_CLIENT_FEE_FIELDS)

/** True when the body names any of the 12 channel fee columns (any value, null included). */
export function hasChannelFeeFields(body: Record<string, unknown>): boolean {
  return CHANNEL_CLIENT_FEE_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(body, field))
}

/**
 * Whether a client write may set the 12 channel fees (B22fix R2): the server
 * read of channel_client_fees (row, else default off; 60 second cache per
 * instance). Read only when the body names one of the 12. A failed read is
 * off, so the 12 are dropped and the rest of the save goes through.
 */
export async function channelClientFeesOnForWrite(
  body: Record<string, unknown>,
  read: () => Promise<boolean> = () => isFeatureOn("channel_client_fees"),
): Promise<boolean> {
  if (!hasChannelFeeFields(body)) return false
  try {
    return (await read()) === true
  } catch (err) {
    console.warn("[clients] channel_client_fees switch read failed; the 12 channel fees are not written", err)
    return false
  }
}

/**
 * Normalize create/update body: name aliases → mp_client_name, drop empties
 * (an explicit null on one of the 12 channel fees is kept), keep only known
 * client columns. The 12 are dropped unless `channelFees` is true (the
 * switch, B22fix R2); without them the result is what it was before B22.
 */
export function normalizeClientWritePayload(
  body: Record<string, unknown>,
  options: { requireIdentity?: boolean; channelFees?: boolean } = {}
): Record<string, unknown> {
  const requireIdentity = options.requireIdentity !== false
  const channelFees = options.channelFees === true
  const { clientname_input, mp_client_name, client_name, ...rest } = body
  const clientName = mp_client_name || client_name || clientname_input
  const merged: Record<string, unknown> = {
    ...rest,
    ...(clientName != null && String(clientName).trim() !== ""
      ? { mp_client_name: String(clientName).trim() }
      : {}),
  }

  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(merged)) {
    if (CHANNEL_FEE_COLUMNS.has(key)) {
      if (!channelFees) continue
      if (value === null) {
        out[key] = null
        continue
      }
    }
    if (key === "retainer_end_month") {
      if (value === undefined) continue
      out[key] = retainerEndMonthForWrite(value)
      continue
    }
    if (value === undefined || value === null || value === "") continue
    if (!(key in WRITABLE_SNAKE_TO_CAMEL) && key !== "id") continue
    if (key === "id") continue
    out[key] = value
  }

  if (requireIdentity) {
    const missing: string[] = []
    if (!out.mp_client_name) missing.push("mp_client_name")
    if (!out.mbaidentifier) missing.push("mbaidentifier")
    if (missing.length > 0) {
      throw new Error(`Missing required fields: ${missing.join(", ")}`)
    }
  }

  return out
}

/** Message prefix the client routes turn into a 400. */
export const INVALID_RETAINER_END_MONTH = "Invalid retainer end month"

/** null or "" clears; "YYYY-MM" or a date in that month saves as YYYY-MM-01; anything else is refused. */
export function retainerEndMonthForWrite(value: unknown): string | null {
  if (value === null || value === "") return null
  const m = /^(\d{4})-(0[1-9]|1[0-2])(-\d{2})?$/.exec(String(value).trim())
  if (!m) throw new Error(`${INVALID_RETAINER_END_MONTH}: ${String(value)}`)
  return `${m[1]}-${m[2]}-01`
}

function snakeToInsertValues(
  snake: Record<string, unknown>
): typeof schema.clients.$inferInsert {
  const values: Record<string, unknown> = {}
  for (const [snakeKey, value] of Object.entries(snake)) {
    const camel = WRITABLE_SNAKE_TO_CAMEL[snakeKey]
    if (!camel) continue
    values[camel] = value
  }
  return values as typeof schema.clients.$inferInsert
}

/** Drop both clients list caches (10min + 30s finance reference). */
export function invalidateAllClientsCaches(): void {
  invalidateClientsCache()
  invalidateCachedClients()
}

/**
 * After ETL explicit-id loads, identity can lag max(id). Advance when behind;
 * never rewind when last_value is already ahead (X9.1).
 */
export async function syncClientsIdSequence(): Promise<void> {
  const db = getDb()
  await db.execute(sql`
    SELECT setval(
      'clients_id_seq',
      GREATEST(
        COALESCE((SELECT MAX(id)::bigint FROM clients), 0),
        (SELECT last_value FROM clients_id_seq)
      ),
      true
    )
  `)
}

/** Message prefix the client routes turn into a 400. */
export const INVALID_MBA_IDENTIFIER = "Invalid MBA identifier"

/**
 * D3 / C-452: a new client code (on create, or a changed code on update) must pass
 * newMbaIdentifierProblem. An unchanged existing code is never checked.
 */
async function assertNewMbaIdentifier(raw: unknown, currentId: number | null): Promise<void> {
  const id = String(raw ?? "").trim()
  const rows = await getDb()
    .select({ id: schema.clients.id, mbaidentifier: schema.clients.mbaidentifier })
    .from(schema.clients)
    .where(sql`mbaidentifier IS NOT NULL AND btrim(mbaidentifier) <> ''`)
  const current = rows.find((r) => Number(r.id) === currentId)
  if (current && String(current.mbaidentifier ?? "").trim().toLowerCase() === id.toLowerCase()) return
  const problem = newMbaIdentifierProblem(id, rows.map((r) => r.mbaidentifier))
  if (problem) throw new Error(`${INVALID_MBA_IDENTIFIER}: ${problem}`)
}

export type ClientWriteResult = {
  row: Record<string, unknown>
}

export async function createClientPostgresFirst(
  body: Record<string, unknown>
): Promise<ClientWriteResult> {
  const snake = normalizeClientWritePayload(body, {
    requireIdentity: true,
    channelFees: await channelClientFeesOnForWrite(body),
  })
  await assertNewMbaIdentifier(snake.mbaidentifier, null)
  // Persist dashboard slug on create (unique index). Rename path preserves slug —
  // see updateClientPostgresFirst (does not auto-refresh from mp_client_name).
  if (!snake.slug) {
    const derived = slugifyClientNameForUrl(snake.mp_client_name)
    if (derived) snake.slug = derived
  }
  // Sequence owns allocation on the hot path (X9.1). Use syncClientsIdSequence
  // after ETL / migration only — never rewind via per-insert setval(MAX).
  const db = getDb()
  const mbaId = String(snake.mbaidentifier ?? "").trim()
  if (snake.m365_is_anchor === undefined && mbaId) {
    const siblings = await db
      .select({ id: schema.clients.id })
      .from(schema.clients)
      .where(
        sql`mbaidentifier IS NOT NULL
          AND btrim(mbaidentifier) <> ''
          AND lower(btrim(mbaidentifier)) = ${mbaId.toLowerCase()}`
      )
      .limit(1)
    snake.m365_is_anchor = siblings.length === 0
  }
  const [inserted] = await db
    .insert(schema.clients)
    .values(snakeToInsertValues(snake))
    .returning()
  if (!inserted?.id) {
    throw new Error("Postgres clients insert returned no id")
  }
  invalidateAllClientsCaches()
  const row = mapClientRowFromPostgres(inserted as Record<string, unknown>)
  return { row }
}

export async function updateClientPostgresFirst(
  id: string | number,
  body: Record<string, unknown>,
  op: "update" | "patch"
): Promise<ClientWriteResult | { notFound: true }> {
  const numericId = Number(id)
  if (!Number.isFinite(numericId) || numericId <= 0) {
    return { notFound: true }
  }
  // Updates may be partial (same as legacy Xano PUT/PATCH).
  // Rename writes `mp_client_name` here and does NOT refresh `slug` — preserve
  // persisted tenant slug unless the body explicitly includes `slug`.
  // Call sites: PUT/PATCH `app/api/clients/[id]/route.ts` → this function.
  const snake = normalizeClientWritePayload(body, {
    requireIdentity: false,
    channelFees: await channelClientFeesOnForWrite(body),
  })
  if (Object.keys(snake).length === 0) {
    const [existing] = await getDb()
      .select()
      .from(schema.clients)
      .where(eq(schema.clients.id, numericId))
      .limit(1)
    if (!existing) return { notFound: true }
    return {
      row: mapClientRowFromPostgres(existing as Record<string, unknown>),
    }
  }

  if (snake.mbaidentifier !== undefined) await assertNewMbaIdentifier(snake.mbaidentifier, numericId)

  const db = getDb()
  const [updated] = await db
    .update(schema.clients)
    .set(snakeToInsertValues(snake))
    .where(eq(schema.clients.id, numericId))
    .returning()
  if (!updated) return { notFound: true }

  invalidateAllClientsCaches()
  const row = mapClientRowFromPostgres(updated as Record<string, unknown>)
  return { row }
}

export type ResolveClientIdLookup = {
  findById: (id: number) => Promise<{ id: number } | null>
  findByName: (name: string) => Promise<{ id: number } | null>
}

/** Resolve media_plan_masters.client_id from PG clients at save time. */
export async function resolveClientIdForMaster(
  input: { clientId?: number | null; mpClientName?: string | null },
  lookup?: ResolveClientIdLookup
): Promise<number | null> {
  const findById =
    lookup?.findById ??
    (async (id: number) => {
      const [row] = await getDb()
        .select({ id: schema.clients.id })
        .from(schema.clients)
        .where(eq(schema.clients.id, id))
        .limit(1)
      return row?.id != null ? { id: Number(row.id) } : null
    })
  const findByName =
    lookup?.findByName ??
    (async (name: string) => {
      const [row] = await getDb()
        .select({ id: schema.clients.id })
        .from(schema.clients)
        .where(sql`lower(trim(${schema.clients.mpClientName})) = ${name.trim().toLowerCase()}`)
        .limit(1)
      return row?.id != null ? { id: Number(row.id) } : null
    })

  const explicit =
    typeof input.clientId === "number" &&
    Number.isFinite(input.clientId) &&
    input.clientId > 0
      ? input.clientId
      : null
  if (explicit != null) {
    const hit = await findById(explicit)
    if (hit) return hit.id
  }
  const name = typeof input.mpClientName === "string" ? input.mpClientName.trim() : ""
  if (name) {
    const hit = await findByName(name)
    if (hit) return hit.id
  }
  return null
}
