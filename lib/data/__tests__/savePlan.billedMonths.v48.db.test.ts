/**
 * V48 A on a real database: keep is a true-up carry. A published tip bills
 * this month (invoiced, sent to accounts) and next month; a new version moves
 * money out of, or into, the invoiced month. Keep leaves the invoiced month as
 * billed and writes billing overrides that carry the difference to the first
 * open month, so the line bills exactly its total (the C-322 probes). The next
 * publish of the same plan does not ask again. Months are relative to today
 * (a carry never lands in a past month). Requires DATABASE_URL (a scratch
 * database: it writes and wipes its own MBA). Skips when unset.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { and, eq } from "drizzle-orm"

import { closeDb, getDb, schema } from "@/db"
import { getMelbourneMonthISO } from "@/lib/dates/melbourne"
import type { FeatureRow } from "@/lib/features/registry"
import { setFeatureRowReaderForTests } from "@/lib/features/server"
import { loadEnvLocalForTests } from "../../testing/loadEnvLocalForTests"
import { SavePlanError, savePlanVersion, type SavePlanVersionInput } from "../savePlan.js"

loadEnvLocalForTests()

const hasDb = Boolean(process.env.DATABASE_URL?.trim())
const MBA = `v48${Date.now().toString(36)}`
const LINE = `${MBA.toUpperCase()}SM1`

const addMonths = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}
const M1 = getMelbourneMonthISO()
const M2 = addMonths(M1, 1)
const M3 = addMonths(M1, 2)
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10)

const row = (key: string, enabled: boolean): FeatureRow => ({ key, enabled, updatedAt: null, updatedBy: null, updatedByName: null, note: null })
const setSwitch = (on: boolean) =>
  setFeatureRowReaderForTests(async () => new Map([["billed_months_choice", row("billed_months_choice", on)]]))

/** A fixed cost social line: $a in M1, $b in M2 and $c in M3 (the campaign runs to M3 when c is given). */
function input(masterId: number, a: number, b: number, over: Partial<SavePlanVersionInput> = {}, c?: number): SavePlanVersionInput {
  const bursts = [
    [M1, a],
    [M2, b],
    [M3, c ?? 0],
  ]
    .filter(([, v]) => Number(v) > 0)
    .map(([m, v]) => ({ startDate: `${m}-01`, endDate: lastDay(String(m)), budget: Number(v), buyAmount: Number(v), calculatedValue: 1 }))
  const total = a + b + (c ?? 0)
  return {
    masterId,
    mbaNumber: MBA,
    versionNumber: 1,
    mode: "publish",
    campaignName: "V48 carry",
    campaignStartDate: `${M1}-01`,
    campaignEndDate: lastDay(c == null ? M2 : M3),
    campaignBudgetCents: total * 100,
    channelFlags: { mp_socialmedia: true },
    feeLoading: {},
    lineItems: [
      {
        lineItemId: LINE,
        channel: "social",
        mediaType: "socialMedia",
        platform: "Meta",
        buyType: "fixed_cost",
        rate: 0,
        enteredAmount: total,
        budgetIncludesFees: false,
        clientPaysForMedia: false,
        approval: "approved",
        bursts,
        attrs: {},
      },
    ],
    billingOverrides: { authoritative: false, clearedLineIds: [] },
    ...over,
  }
}

async function wipe(): Promise<void> {
  const db = getDb()
  const masters = await db.select({ id: schema.mediaPlanMasters.id }).from(schema.mediaPlanMasters).where(eq(schema.mediaPlanMasters.mbaNumber, MBA))
  for (const m of masters) {
    await db.update(schema.mediaPlanMasters).set({ publishedVersionId: null }).where(eq(schema.mediaPlanMasters.id, m.id))
    await db.delete(schema.mediaPlanVersions).where(eq(schema.mediaPlanVersions.masterId, m.id))
    await db.delete(schema.mediaPlanMasters).where(eq(schema.mediaPlanMasters.id, m.id))
  }
  await db.delete(schema.financeBillingRecords).where(eq(schema.financeBillingRecords.mbaNumber, MBA))
}

/** Publish v1 ($3,000 in M1, $3,100 in M2, or `first` instead) with the switch off, then invoice M1. */
async function tipWithInvoicedMonth(first?: (masterId: number) => SavePlanVersionInput): Promise<number> {
  await wipe()
  const db = getDb()
  const [master] = await db
    .insert(schema.mediaPlanMasters)
    .values({ mbaNumber: MBA, campaignName: "V48 carry", campaignStatus: "Booked", campaignBudgetCents: 610_000 })
    .returning({ id: schema.mediaPlanMasters.id })
  setSwitch(false)
  await savePlanVersion(first ? first(master!.id) : input(master!.id, 3000, 3100))
  await db.insert(schema.financeBillingRecords).values({
    invoiceKey: `media:${MBA}:${M1}`,
    mbaNumber: MBA,
    billingMonth: M1,
    billingType: "media",
    exportedAt: new Date().toISOString(),
  } as typeof schema.financeBillingRecords.$inferInsert)
  return master!.id
}

async function billing(versionId: number): Promise<Record<string, number>> {
  const rows = await getDb()
    .select()
    .from(schema.scheduleMonths)
    .where(and(eq(schema.scheduleMonths.versionId, versionId), eq(schema.scheduleMonths.basis, "billing"), eq(schema.scheduleMonths.component, "media")))
  const out: Record<string, number> = {}
  for (const r of rows) out[String(r.month).slice(0, 7)] = (out[String(r.month).slice(0, 7)] ?? 0) + Number(r.amountCents)
  return out
}

async function blobMedia(versionId: number): Promise<Record<string, number>> {
  const [v] = await getDb().select({ blob: schema.mediaPlanVersions.legacySchedules }).from(schema.mediaPlanVersions).where(eq(schema.mediaPlanVersions.id, versionId))
  const months = (v?.blob as { billingSchedule: Array<{ monthYear: string; mediaTotal: string }> }).billingSchedule
  return Object.fromEntries(months.map((m) => [m.monthYear, Math.round(Number(String(m.mediaTotal).replace(/[$,]/g, "")) * 100)]))
}

test("V48 (C-322 probe): money moved out of an invoiced month bills the line total once, as overrides", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(() => setSwitch(false))
  const masterId = await tipWithInvoicedMonth()
  setSwitch(true)
  // New version: M1 $0, M2 $6,100. Plain keep would bill $9,100.
  await assert.rejects(
    () => savePlanVersion(input(masterId, 0, 6100)),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLED_MONTHS_CHOICE_REQUIRED",
  )
  const saved = await savePlanVersion(input(masterId, 0, 6100, { billedMonthsChoice: "keep" }))
  assert.deepEqual(await billing(saved.versionId), { [M1]: 300_000, [M2]: 310_000 })
  assert.equal(Object.values(await blobMedia(saved.versionId)).reduce((s, v) => s + v, 0), 610_000)

  const overrides = await getDb().select().from(schema.billingOverrides).where(eq(schema.billingOverrides.versionId, saved.versionId))
  assert.equal(overrides.length, 1)
  assert.equal(overrides[0]!.component, "media")
  assert.match(String(overrides[0]!.reason), /^V48 carry from /)
  assert.deepEqual(overrides[0]!.months, [
    { month: M1, amount: 3000 },
    { month: M2, amount: 3100 },
  ])

  // Keep is remembered: the same plan publishes again without a choice.
  const again = await savePlanVersion(input(masterId, 0, 6100))
  assert.deepEqual(await billing(again.versionId), { [M1]: 300_000, [M2]: 310_000 })
})

test("V48: a partial MBA line that also bills outside the selection is refused, not dropped (review R1)", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(() => setSwitch(false))
  const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
  const label = (m: string) => `${NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
  const scope = { mbaScope: { lineItemIds: null, monthYears: [label(M1), label(M2)] } }
  // $1,000 in each of M1 to M3; the MBA selects M1 and M2; M1 is invoiced.
  const masterId = await tipWithInvoicedMonth((id) => input(id, 1000, 1000, scope, 1000))
  setSwitch(true)
  await assert.rejects(
    () => savePlanVersion(input(masterId, 0, 2000, { ...scope, billedMonthsChoice: "keep" }, 1000)),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLED_MONTHS_KEEP_FAILED" && /outside this MBA/.test(e.message),
  )
  // A line inside the selection carries as usual.
  const inside = await savePlanVersion(input(masterId, 0, 2000, { ...scope, billedMonthsChoice: "keep" }))
  assert.deepEqual(await billing(inside.versionId), { [M1]: 100_000, [M2]: 100_000 })
})

test("V48: a carried line keeps its existing override's reason (review R2)", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(() => setSwitch(false))
  const masterId = await tipWithInvoicedMonth()
  setSwitch(true)
  // The new version bills the line by a prepayment override that moves M1's $3,000 into M2.
  const plan = input(masterId, 3000, 3100, { billedMonthsChoice: "keep", billingOverrides: { authoritative: true, clearedLineIds: [] } })
  plan.lineItems = plan.lineItems.map((l) => ({
    ...l,
    billingOverride: { mode: "manual", reason: "prepayment", months: [{ month: M1, amount: 0 }, { month: M2, amount: 6100 }], dateBasis: "" },
  }))
  const saved = await savePlanVersion(plan)
  const [row] = await getDb().select().from(schema.billingOverrides).where(eq(schema.billingOverrides.versionId, saved.versionId))
  assert.equal(row?.reason, "prepayment")
  assert.deepEqual(row?.months, [
    { month: M1, amount: 3000 },
    { month: M2, amount: 3100 },
  ])
  assert.deepEqual(await billing(saved.versionId), { [M1]: 300_000, [M2]: 310_000 })
})

test("V48 (C-322 probe): money moved into an invoiced month bills the line total once", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(async () => {
    setSwitch(false)
    await wipe()
    await closeDb()
  })
  const masterId = await tipWithInvoicedMonth()
  setSwitch(true)
  // A cut below what is invoiced can't be carried: refused until credits (S11), nothing written.
  await assert.rejects(
    () => savePlanVersion(input(masterId, 2000, 0, { billedMonthsChoice: "keep" })),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLED_MONTHS_KEEP_FAILED" && /S11/.test(e.message),
  )
  // New version: M1 $6,100, M2 $0. Plain keep would bill $3,000.
  const saved = await savePlanVersion(input(masterId, 6100, 0, { billedMonthsChoice: "keep" }))
  assert.deepEqual(await billing(saved.versionId), { [M1]: 300_000, [M2]: 310_000 })

  // The carry is an override: a later budget change asks for the months to be adjusted, as any override does.
  await assert.rejects(
    () => savePlanVersion(input(masterId, 7000, 0, { billedMonthsChoice: "keep" })),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLING_OVERRIDE_SUM_VIOLATION",
  )
})
