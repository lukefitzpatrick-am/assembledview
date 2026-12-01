/** L4: assign client records old and new client in its own transaction, fail closed. */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const state = { edits: [] as Record<string, unknown>[], committed: false, failAudit: false }

function sqlText(query: unknown): string {
  return ((query as { queryChunks?: unknown[] }).queryChunks ?? [])
    .map((c) => (c && typeof c === "object" && "value" in (c as object) ? ((c as { value: string[] }).value ?? []).join("") : ""))
    .join(" ")
}

function answer(text: string): Record<string, unknown>[] {
  if (/SELECT id, invoice_key/.test(text)) return [{ id: 5, invoice_key: "xero:inv-1" }]
  if (/SELECT xero_contact_id/.test(text)) return [{ xero_contact_id: "contact-1" }]
  if (/SELECT clients_id FROM finance_billing_records/.test(text)) return [{ clients_id: 3 }]
  if (/SELECT client_id FROM xero_contact_links/.test(text)) return [{ client_id: 3 }]
  return []
}

vi.mock("@/db", async () => {
  const { schema } = await vi.importActual<typeof import("@/db")>("@/db")
  const execute = async (q: unknown) => answer(sqlText(q))
  return {
    schema,
    getDb: () => ({
      execute,
      transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const pending: Record<string, unknown>[] = []
        await fn({
          execute,
          insert: () => ({
            values: async (v: Record<string, unknown>[]) => {
              if (state.failAudit) throw new Error("insert failed")
              pending.push(...v)
            },
          }),
        })
        state.committed = true
        state.edits.push(...pending)
      },
    }),
  }
})

const { assignClientAndLearnLink } = await import("../contactLinks")

beforeEach(() => {
  state.edits = []
  state.committed = false
  state.failAudit = false
})

describe("assign client (L4)", () => {
  it("records the old and new client on the record and the contact link", async () => {
    await assignClientAndLearnLink({ billingRecordId: 5, clientsId: 9, clientName: "Acme" }, "luke@example.com")
    expect(state.edits.map((e) => [e.fieldName, e.oldValue, e.newValue, e.editedByName])).toEqual([
      ["clients_id", "3", "9", "luke@example.com"],
      ["xero_contact:contact-1", "3", "9", "luke@example.com"],
    ])
  })

  it("a failed audit insert refuses the change", async () => {
    state.failAudit = true
    await expect(assignClientAndLearnLink({ billingRecordId: 5, clientsId: 9, clientName: "Acme" }, "a@x")).rejects.toThrow()
    expect(state.committed).toBe(false)
  })
})
