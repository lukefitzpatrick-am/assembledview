/**
 * Tenant slug membership and the client-invoices flag for
 * GET /api/dashboard/[slug]/invoices.
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest } from "next/server"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

const getSessionMock = mock.fn(async (_req?: unknown) => null as null | { user: Record<string, unknown> })
const fetchRowMock = mock.fn(async (_slug: string) => null as null | Record<string, unknown>)
const fetchGroupMock = mock.fn(async (_slug: string) => null as null | {
  anchor: Record<string, unknown>
  members: Record<string, unknown>[]
  mbaidentifier: string | null
  nameSlugs: Set<string>
})
const loadMock = mock.fn(async (_clientId: number) => ({
  totalBasis: "inc_gst" as const,
  invoices: [
    {
      xeroInvoiceId: "inv-1",
      invoiceNumber: "INV-1",
      issueDate: "2026-08-01",
      dueDate: "2026-08-15",
      totalCents: 11000,
      amountDueCents: 11000,
      amountPaidCents: 0,
      fullyPaidDate: null,
      mbaNumber: "ACME001",
      hasPdf: true,
      state: "overdue" as const,
      daysOverdue: 10,
    },
  ],
  summary: {
    outstandingCents: 11000,
    overdueCents: 11000,
    overdueCount: 1,
    oldestOverdueDueDate: "2026-08-15",
  },
}))

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", {
    namedExports: {
      auth0: { getSession: getSessionMock },
    },
  })
  await mock.module!("@/lib/clients/fetchClientRowByUrlSlug", {
    namedExports: {
      fetchXanoClientRowByUrlSlug: fetchRowMock,
      fetchClientGroupByUrlSlug: fetchGroupMock,
    },
  })
  await mock.module!("@/lib/finance/invoices/clientInvoices", {
    namedExports: {
      loadClientInvoicesForClient: loadMock,
    },
  })
}

const ROLE_CLAIM = "https://assembledview.com/roles"

function clientUser(slugs: string[]) {
  return {
    email: "client@example.com",
    [ROLE_CLAIM]: ["client"],
    app_metadata: {
      role: "client",
      client_slug: slugs[0] ?? "",
      client_slugs: slugs,
    },
  }
}

function adminUser() {
  return {
    email: "admin@example.com",
    [ROLE_CLAIM]: ["admin"],
    app_metadata: { role: "admin" },
  }
}


async function getInvoices(slug: string) {
  const { GET } = await import("../../../app/api/dashboard/[slug]/invoices/route.js")
  return GET(new NextRequest(`http://localhost/api/dashboard/${slug}/invoices`), {
    params: Promise.resolve({ slug }),
  })
}

test("GET /api/dashboard/[slug]/invoices — admin sees the list", { skip }, async () => {
  getSessionMock.mock.resetCalls()
  getSessionMock.mock.mockImplementation(async () => ({ user: adminUser() }))
  fetchRowMock.mock.resetCalls()
  fetchRowMock.mock.mockImplementation(async () => ({ id: 7, slug: "acme" }))
  fetchGroupMock.mock.resetCalls()
  loadMock.mock.resetCalls()

  const res = await getInvoices("acme")
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.equal(body.totalBasis, "inc_gst")
  assert.equal(body.invoices[0].xeroInvoiceId, "inv-1")
  assert.equal(loadMock.mock.calls[0]?.arguments[0], 7)
})

test("GET /api/dashboard/[slug]/invoices — a client always gets 404 (client invoices retired)", { skip }, async () => {
  getSessionMock.mock.resetCalls()
  getSessionMock.mock.mockImplementation(async () => ({ user: clientUser(["acme"]) }))
  fetchRowMock.mock.resetCalls()
  loadMock.mock.resetCalls()

  const res = await getInvoices("acme")
  assert.equal(res.status, 404)
  assert.deepEqual(await res.json(), { error: "not found" })
  assert.equal(fetchRowMock.mock.calls.length, 0)
  assert.equal(loadMock.mock.calls.length, 0)
})
