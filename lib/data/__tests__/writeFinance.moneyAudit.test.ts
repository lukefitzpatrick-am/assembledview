/**
 * L4 phase 2: a billing record or line change writes its finance_edits rows
 * in the same transaction, and a failed audit insert rolls the change back.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

type Row = Record<string, unknown>
const state = {
  committed: [] as string[],
  edits: [] as Row[],
  failAudit: false,
  record: { id: 7, invoice_key: "app:7", approved_at: null, notes: "old", po_number: "PO1", status: "draft" } as Row,
  line: { id: 9, finance_billing_records_id: 7, amount: "100.00", description: "TV", item_code: "TV" } as Row,
}

function sqlText(query: unknown): string {
  const chunks = (query as { queryChunks?: unknown[] }).queryChunks ?? []
  return chunks
    .map((c) => (c && typeof c === "object" && "value" in (c as object) ? ((c as { value: string[] }).value ?? []).join("") : ""))
    .join(" ")
}

function answer(text: string): Row[] {
  if (/SELECT invoice_key, approved_at/.test(text) || /SELECT r\.invoice_key/.test(text)) {
    return [{ invoice_key: state.record.invoice_key, approved_at: state.record.approved_at }]
  }
  if (/SELECT \* FROM finance_billing_records/.test(text)) return [{ ...state.record }]
  if (/SELECT \* FROM finance_billing_line_items/.test(text)) return [{ ...state.line }]
  if (/UPDATE finance_billing_records/.test(text)) return [{ ...state.record, notes: "new" }]
  if (/UPDATE finance_billing_line_items/.test(text)) return [{ ...state.line, amount: "150.00" }]
  if (/INSERT INTO finance_billing_line_items/.test(text)) return [{ id: 10, finance_billing_records_id: 7, amount: "5.00", item_code: "FEE" }]
  if (/DELETE FROM finance_billing_line_items/.test(text)) return [{ ...state.line }]
  return []
}

vi.mock("@/db", () => {
  const exec = async (q: unknown) => answer(sqlText(q))
  return {
    schema: { financeEdits: { _: "finance_edits" } },
    getDb: () => ({
      execute: exec,
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const pending: string[] = []
        const pendingEdits: Row[] = []
        const tx = {
          execute: async (q: unknown) => {
            pending.push(sqlText(q))
            return exec(q)
          },
          insert: () => ({
            values: async (values: Row[]) => {
              if (state.failAudit) throw new Error("finance_edits insert failed")
              pendingEdits.push(...values)
            },
          }),
        }
        const result = await fn(tx) // a throw here means rollback: nothing below runs
        state.committed.push(...pending)
        state.edits.push(...pendingEdits)
        return result
      },
    }),
  }
})

vi.mock("@/lib/data/readFinance", () => ({
  mapFinanceBillingLineItemFromPostgres: (r: Row) => r,
  mapFinanceBillingRecordFromPostgres: (r: Row) => r,
  mapFinanceEditFromPostgres: (r: Row) => r,
}))

const wf = await import("../writeFinance")

beforeEach(() => {
  state.committed = []
  state.edits = []
  state.failAudit = false
})

describe("billing writes record their before and after (L4)", () => {
  it("a record PATCH writes one field_change per changed field, by the editor", async () => {
    await wf.patchFinanceBillingRecordById(7, { notes: "new" }, "luke@example.com")
    expect(state.edits).toEqual([
      expect.objectContaining({
        financeBillingRecordsId: 7,
        editType: "field_change",
        fieldName: "notes",
        oldValue: "old",
        newValue: "new",
        editedByName: "luke@example.com",
        recordType: "billing_record",
      }),
    ])
  })

  it("line add, edit and delete each record the line", async () => {
    await wf.createFinanceBillingLineItem({ finance_billing_records_id: 7, item_code: "FEE", amount: 5 }, "a@x")
    await wf.patchFinanceBillingLineItemById(9, { amount: 150 }, "a@x")
    await wf.deleteFinanceBillingLineItemById(9, "a@x")
    expect(state.edits.map((e) => [e.editType, e.fieldName, e.oldValue, e.newValue])).toEqual([
      ["line_add", "line_item", null, expect.stringContaining('"amount":"5.00"')],
      ["field_change", "amount", "100.00", "150.00"],
      ["line_remove", "line_item", expect.stringContaining('"amount":"100.00"'), null],
    ])
    expect(state.edits.every((e) => e.recordType === "billing_line")).toBe(true)
  })

  it("a failed audit insert rolls the change back (fail closed)", async () => {
    state.failAudit = true
    await expect(wf.patchFinanceBillingRecordById(7, { notes: "new" }, "a@x")).rejects.toThrow()
    await expect(wf.patchFinanceBillingLineItemById(9, { amount: 150 }, "a@x")).rejects.toThrow()
    await expect(wf.deleteFinanceBillingLineItemById(9, "a@x")).rejects.toThrow()
    await expect(wf.createFinanceBillingLineItem({ finance_billing_records_id: 7, amount: 5 }, "a@x")).rejects.toThrow()
    expect(state.committed).toEqual([])
  })

  it("no editor, no change", async () => {
    await expect(wf.patchFinanceBillingRecordById(7, { notes: "new" }, " ")).rejects.toThrow(/no editor/)
    expect(state.committed).toEqual([])
  })
})
