/**
 * S11 on a real database (switch `billing_credits`): "Adjust with a credit"
 * publishes a cut below what is invoiced. The invoiced month comes down by
 * what open months can't absorb, and that amount is owed back on a credit
 * note: its own finance record, dated the month it is raised, linked to the
 * invoice it corrects, one negative line per plan line. A finance admin
 * approves it and Send to accounts lists it. A credit locks no plan month.
 * Requires DATABASE_URL (a scratch database: it writes and wipes its own MBA).
 * Skips when unset.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { and, eq, like } from "drizzle-orm"

import { closeDb, getDb, schema } from "@/db"
import { setFinanceBillingRecordApproved } from "@/lib/data/writeFinance"
import { getMelbourneMonthISO } from "@/lib/dates/melbourne"
import type { FeatureRow } from "@/lib/features/registry"
import { setFeatureRowReaderForTests } from "@/lib/features/server"
import { loadBilledMonthsBase } from "@/lib/finance/billedMonths/load"
import { loadCreditRecordsForMonth } from "@/lib/finance/credits"
import { buildInvoiceLinesCsv } from "@/lib/finance/invoiceLinesCsv"
import { packRowsFromBillingRecords } from "@/lib/finance/sendToAccounts"
import { loadEnvLocalForTests } from "../../testing/loadEnvLocalForTests"
import { SavePlanError, savePlanVersion, type SavePlanVersionInput } from "../savePlan.js"

loadEnvLocalForTests()

const hasDb = Boolean(process.env.DATABASE_URL?.trim())
const MBA = `s11${Date.now().toString(36)}`
const LINE = `${MBA.toUpperCase()}SM1`

const addMonths = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}
const M1 = getMelbourneMonthISO()
const M2 = addMonths(M1, 1)
const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10)

const row = (key: string, enabled: boolean): FeatureRow => ({ key, enabled, updatedAt: null, updatedBy: null, updatedByName: null, note: null })
const setSwitches = (billedMonths: boolean, credits: boolean) =>
  setFeatureRowReaderForTests(
    async () =>
      new Map([
        ["billed_months_choice", row("billed_months_choice", billedMonths)],
        ["billing_credits", row("billing_credits", credits)],
      ]),
  )

/** A fixed cost social line: $a in M1, $b in M2. */
function input(masterId: number, a: number, b: number, over: Partial<SavePlanVersionInput> = {}): SavePlanVersionInput {
  const bursts = [
    [M1, a],
    [M2, b],
  ]
    .filter(([, v]) => Number(v) > 0)
    .map(([m, v]) => ({ startDate: `${m}-01`, endDate: lastDay(String(m)), budget: Number(v), buyAmount: Number(v), calculatedValue: 1 }))
  return {
    masterId,
    mbaNumber: MBA,
    versionNumber: 1,
    mode: "publish",
    campaignName: "S11 credit",
    campaignStartDate: `${M1}-01`,
    campaignEndDate: lastDay(M2),
    campaignBudgetCents: (a + b) * 100,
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
        enteredAmount: a + b,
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
  const records = await db.select({ id: schema.financeBillingRecords.id }).from(schema.financeBillingRecords).where(eq(schema.financeBillingRecords.mbaNumber, MBA))
  for (const r of records) await db.delete(schema.financeBillingLineItems).where(eq(schema.financeBillingLineItems.financeBillingRecordsId, r.id))
  await db.delete(schema.financeBillingRecords).where(eq(schema.financeBillingRecords.mbaNumber, MBA))
}

/** Publish v1 ($3,000 in M1, $3,100 in M2) with the gate off, then invoice M1. */
async function tipWithInvoicedMonth(invoicedCents = 300_000): Promise<number> {
  await wipe()
  const db = getDb()
  const [master] = await db
    .insert(schema.mediaPlanMasters)
    .values({ mbaNumber: MBA, campaignName: "S11 credit", mpClientName: "Krusty Krab", campaignStatus: "Booked", campaignBudgetCents: 610_000 })
    .returning({ id: schema.mediaPlanMasters.id })
  setSwitches(false, false)
  await savePlanVersion(input(master!.id, 3000, 3100))
  await db.insert(schema.financeBillingRecords).values({
    invoiceKey: `media:${MBA}:${M1}`,
    mbaNumber: MBA,
    billingMonth: M1,
    billingType: "media",
    approvedAmountCents: invoicedCents,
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

const creditRows = () =>
  getDb().select().from(schema.financeBillingRecords).where(like(schema.financeBillingRecords.invoiceKey, `credit:${MBA}:%`))

test("S11: with billing_credits off, a credit is refused and nothing is written", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(() => setSwitches(false, false))
  const masterId = await tipWithInvoicedMonth()
  setSwitches(true, false)
  await assert.rejects(
    () => savePlanVersion(input(masterId, 2000, 0, { billedMonthsChoice: "credit" })),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLED_MONTHS_CREDIT_UNAVAILABLE",
  )
  await assert.rejects(
    () => savePlanVersion(input(masterId, 2000, 0, { billedMonthsChoice: "keep" })),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLED_MONTHS_KEEP_FAILED" && /not switched on yet/.test(e.message),
  )
  assert.equal((await creditRows()).length, 0)
})

test("S11: a cut below what is invoiced publishes with a credit note for what open months can't absorb", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(() => setSwitches(false, false))
  const masterId = await tipWithInvoicedMonth()
  setSwitches(true, true)
  // The plan asks, and says credits are available.
  await assert.rejects(
    () => savePlanVersion(input(masterId, 2000, 0)),
    (e: unknown) =>
      e instanceof SavePlanError &&
      e.code === "BILLED_MONTHS_CHOICE_REQUIRED" &&
      (e.details as { creditsAvailable?: boolean }).creditsAvailable === true,
  )
  // Keep alone can't place the $1,000 cut, and says to choose a credit.
  await assert.rejects(
    () => savePlanVersion(input(masterId, 2000, 0, { billedMonthsChoice: "keep" })),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLED_MONTHS_KEEP_FAILED" && /Adjust with a credit/.test(e.message),
  )
  assert.equal((await creditRows()).length, 0)

  // New version: $2,000 in total. M2 goes to $0, M1 comes down $1,000 and that $1,000 is credited.
  const saved = await savePlanVersion(input(masterId, 2000, 0, { billedMonthsChoice: "credit" }))
  assert.deepEqual(await billing(saved.versionId), { [M1]: 200_000 })
  const [override] = await getDb().select().from(schema.billingOverrides).where(eq(schema.billingOverrides.versionId, saved.versionId))
  assert.match(String(override?.reason), /^V48 carry from .*, credit against /)

  const [credit] = await creditRows()
  assert.ok(credit)
  assert.equal(credit.invoiceKey, `credit:${MBA}:${M1}:v${saved.versionNumber}`)
  assert.equal(credit.billingType, "credit")
  assert.equal(credit.billingMonth, M1)
  assert.equal(Number(credit.total), -1000)
  assert.equal(credit.clientName, "Krusty Krab")
  assert.equal(credit.approvedAt, null)
  assert.match(String(credit.notes), new RegExp(`media:${MBA}:${M1}`))
  const lines = await getDb().select().from(schema.financeBillingLineItems).where(eq(schema.financeBillingLineItems.financeBillingRecordsId, credit.id))
  assert.equal(lines.length, 1)
  assert.equal(Number(lines[0]!.amount), -1000)
  assert.equal(lines[0]!.lineItemId, LINE)
  assert.match(String(lines[0]!.description), /^Credit against .*: Meta socialMedia$/)

  // The same plan publishes again without a choice and raises no second credit.
  await savePlanVersion(input(masterId, 2000, 0))
  assert.equal((await creditRows()).length, 1)

  // Send to accounts: listed to approve, then in the pack once approved, as a credit note row.
  const [loaded] = await loadCreditRecordsForMonth(getDb(), M1)
  assert.equal(loaded?.billing_type, "credit")
  assert.equal(loaded?.total, -1000)
  assert.equal(packRowsFromBillingRecords([loaded!], M1, { linkedClientIds: new Set(), legalNameByClientId: new Map() }).length, 0)
  await setFinanceBillingRecordApproved({
    invoiceKey: credit.invoiceKey!,
    approvedBy: 1,
    approvedByName: "Finance admin",
    approvedAmountCents: -100_000,
    approvedLinesHash: "h",
  })
  const [approved] = await loadCreditRecordsForMonth(getDb(), M1)
  assert.ok(approved?.approved_at)
  const [pack] = packRowsFromBillingRecords([approved!], M1, { linkedClientIds: new Set(), legalNameByClientId: new Map() })
  assert.equal(pack?.billingType, "credit")
  assert.equal(pack?.total, -1000)
  const csv = buildInvoiceLinesCsv([approved!])
  assert.match(csv, /^line,"Krusty Krab",.*,credit,approved,.*"Credit note","socialMedia","Credit against .*",-1000\.00$/m)
  assert.match(csv, /^total,.*,-1000\.00$/m)
})

test("S11 (review R2): no credit when the published plan is not what was invoiced", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(() => setSwitches(false, false))
  // The plan bills $3,000 in M1 but $2,500 was invoiced.
  const masterId = await tipWithInvoicedMonth(250_000)
  setSwitches(true, true)
  await assert.rejects(
    () => savePlanVersion(input(masterId, 2000, 0, { billedMonthsChoice: "credit" })),
    (e: unknown) => e instanceof SavePlanError && e.code === "BILLED_MONTHS_KEEP_FAILED" && /invoiced at \$2,500\.00/.test(e.message),
  )
  assert.equal((await creditRows()).length, 0)
})

test("S11: a sent credit note locks no plan month", async (t) => {
  if (!hasDb) return t.skip("DATABASE_URL not set")
  t.after(async () => {
    setSwitches(false, false)
    await wipe()
    await closeDb()
  })
  await tipWithInvoicedMonth()
  await getDb().insert(schema.financeBillingRecords).values({
    invoiceKey: `credit:${MBA}:${M2}:v9`,
    mbaNumber: MBA,
    billingMonth: M2,
    billingType: "credit",
    total: "-10.00",
    approvedAt: new Date().toISOString(),
    exportedAt: new Date().toISOString(),
  } as typeof schema.financeBillingRecords.$inferInsert)
  const loaded = await loadBilledMonthsBase(getDb(), { mbaNumber: MBA })
  assert.deepEqual(loaded.invoiced.map((m) => m.month), [M1])
  assert.ok(!loaded.lockedMonths.includes(M2))
})
