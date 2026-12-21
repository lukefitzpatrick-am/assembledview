import assert from "node:assert/strict"
import test from "node:test"

import { FinanceBillingWriteError, markXeroCheckExplained, type FinanceExecutor } from "../writeFinance"

function fake(found: number, written: number): { executor: FinanceExecutor; calls: number } {
  const state = { calls: 0 }
  const executor = {
    execute: async () => {
      state.calls += 1
      return (state.calls === 1 ? [{ n: found }] : Array.from({ length: written }, (_, i) => ({ id: i + 1 }))) as never
    },
  } as unknown as FinanceExecutor
  return { executor, get calls() { return state.calls } }
}

test("Q878: Mark explained needs a note and the records, and changes them in one statement", async () => {
  const empty = fake(1, 1)
  await assert.rejects(
    markXeroCheckExplained({ invoiceKeys: ["media:A1:2026-10"], note: "  ", editedByName: "finance-admin" }, empty.executor),
    (e: unknown) => e instanceof FinanceBillingWriteError && e.code === "BAD_REQUEST",
  )
  assert.equal(empty.calls, 0)

  const missing = fake(1, 0)
  await assert.rejects(
    markXeroCheckExplained({ invoiceKeys: ["media:A1:2026-10", "media:A1:2026-11"], note: "Billed together", editedByName: "x" }, missing.executor),
    (e: unknown) => e instanceof FinanceBillingWriteError && e.code === "NOT_FOUND",
  )
  assert.equal(missing.calls, 1)

  const ok = fake(2, 2)
  const marked = await markXeroCheckExplained(
    { invoiceKeys: ["media:A1:2026-10", "media:A1:2026-11", "media:A1:2026-10"], note: "Billed together on INV-1519", editedByName: "x" },
    ok.executor,
  )
  assert.equal(marked, 2)
  assert.equal(ok.calls, 2)
})
