import assert from "node:assert/strict"
import test from "node:test"

import { activeClients, archiveRefusal, isClientArchived } from "@/lib/clients/archive"

test("archived rows leave pickers, in either key shape", () => {
  const rows = [{ id: 1, archived_at: null }, { id: 2, archived_at: "2026-12-16T00:00:00Z" }, { id: 3, archivedAt: "2026-12-16" }, { id: 4 }]
  assert.deepEqual(activeClients(rows).map((r) => r.id), [1, 4])
  assert.equal(isClientArchived(null), false)
})

test("Q705: anything live, upcoming or unpaid blocks archiving", () => {
  assert.equal(archiveRefusal({ openCampaigns: [], unpaidInvoices: 0 }), null)
  assert.match(archiveRefusal({ openCampaigns: [{ mba: "golf025", name: "Summer" }], unpaidInvoices: 0}) ?? "", /golf025/)
  assert.match(archiveRefusal({ openCampaigns: [], unpaidInvoices: 2 }) ?? "", /2 unpaid invoices/)
  assert.match(archiveRefusal({ openCampaigns: [], unpaidInvoices: 1 }) ?? "", /1 unpaid invoice\./)
  assert.ok(archiveRefusal({ openCampaigns: [], unpaidInvoices: null }), "a failed invoice read blocks too")
})
