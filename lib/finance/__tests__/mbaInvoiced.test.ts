/**
 * Work view billing (option A): `readMbaInvoiced` reads the version the
 * master's published_version_id points at (never the highest), sums sent
 * invoices for the MBA, and says when there is no published plan.
 * Requires --experimental-test-module-mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

let master: Record<string, unknown> | null = null
let executed = 0
const schedule = (amount: string) => ({
  billingSchedule: [{ monthYear: "January 2027", mediaTotal: amount, feeTotal: "0", adservingTechFees: "0", production: "0" }],
})

if (supportsMockModule()) {
  await mock.module!("server-only", { namedExports: {} })
  await mock.module!("@/lib/data/readMediaPlans", {
    namedExports: {
      readPlanMasterByMba: async () => master,
      readPlanVersionsByMba: async () => [
        { id: 7, version_number: 1, ...schedule("1000") },
        { id: 9, version_number: 3, ...schedule("5000") },
      ],
    },
  })
  await mock.module!("@/db", {
    namedExports: {
      schema: {},
      getDb: () => ({
        execute: async () => {
          executed += 1
          return [{ cents: "40000" }]
        },
      }),
    },
  })
}

test("published pointer, sent invoices and no published plan", { skip }, async () => {
  const { readMbaInvoiced } = await import("../mbaInvoiced.server.js")
  assert.equal(await readMbaInvoiced("GOLF025"), null)
  master = { mba_number: "GOLF025", published_version_id: null }
  assert.deepEqual(await readMbaInvoiced("golf025"), { mba_number: "GOLF025", published: false })
  assert.equal(executed, 0)
  master = { mba_number: "GOLF025", published_version_id: 7 }
  const r = await readMbaInvoiced("golf025")
  assert.ok(r && r.published)
  assert.equal(r.invoiced_cents, 40000)
  assert.equal(r.plan_total_cents, 100000, "version 7, not the highest version 9")
  assert.equal(r.invoiced_pct, 40)
  assert.equal(r.above_plan_cents, 0)
})
