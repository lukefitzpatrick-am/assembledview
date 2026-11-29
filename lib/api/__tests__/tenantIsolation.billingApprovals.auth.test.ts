/**
 * Tenant isolation for:
 *   GET  /api/billing-overrides
 *   POST /api/billing-overrides/replace_line
 *   POST /api/billing-overrides/reset_line
 *   POST /api/billing-overrides/refetch-anomaly
 *   POST /api/billing-overrides/working-dedupe-anomaly (and the B20 alias reconcile kind)
 *   GET  /api/mba-line-approvals
 *   PATCH /api/mba-line-approvals
 *
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

const getCurrentUserMock = mock.fn(async (_req?: unknown) => ({
  id: 1,
  name: "client@example.com",
  email: "client@example.com",
}))
const checkClientMbaAccessMock = mock.fn(
  async (_req: unknown, _mba: string) =>
    ({ ok: true, isClient: false }) as
      | { ok: true; isClient: boolean }
      | { ok: false; response: Response }
)
const resolveMbaNumberForVersionIdMock = mock.fn(
  async (_versionId: string | number) => null as string | null
)
const readBillingOverridesForVersionMock = mock.fn(async (_versionId: string | number) => [
  { id: 1, line_item_id: "BICAU002SE1", media_plan_version: 42 },
])
const replaceBillingOverrideLineMock = mock.fn(async () => ({ replaced: 1 }))
const resetBillingOverrideLineMock = mock.fn(async () => ({ deleted: 1 }))
const readMbaLineApprovalsMock = mock.fn(async () => ({
  ok: true as const,
  available: true,
  lines: [{ line_item_id: "BICAU002SE1", media_type: "search", approved: true }],
}))
const writeMbaLineApprovalsMock = mock.fn(async () => ({
  ok: true as const,
  data: { updated: 1 },
}))
const dbExecuteMock = mock.fn(async () => undefined)
// Clients never write billing: the write routes run requireFinanceAdmin first.
// These tenant tests run behind a passed staff gate; the refusals are below.
let financeAdminAllowed = true
const requireFinanceAdminMock = mock.fn(async () =>
  financeAdminAllowed
    ? { session: { user: {} }, roles: ["admin"], clientSlug: null, grantedByAllowlist: false }
    : { response: NextResponse.json({ error: "forbidden" }, { status: 403 }) }
)

if (supportsMockModule()) {
  await mock.module!("@/lib/auth/getCurrentUser", {
    namedExports: {
      getCurrentUser: getCurrentUserMock,
    },
  })
  await mock.module!("@/lib/requireRole", {
    namedExports: {
      requireFinanceAdmin: requireFinanceAdminMock,
    },
  })
  await mock.module!("@/lib/auth/checkClientMbaAccess", {
    namedExports: {
      checkClientMbaAccess: checkClientMbaAccessMock,
    },
  })
  await mock.module!("@/lib/data/resolveMbaNumberForVersionId", {
    namedExports: {
      resolveMbaNumberForVersionId: resolveMbaNumberForVersionIdMock,
    },
  })
  await mock.module!("@/lib/data/readFinance", {
    namedExports: {
      readBillingOverridesForVersion: readBillingOverridesForVersionMock,
    },
  })
  await mock.module!("@/lib/data/writeBillingOverrides", {
    namedExports: {
      BillingOverrideWriteError: class BillingOverrideWriteError extends Error {
        constructor(
          public readonly code: string,
          message: string
        ) {
          super(message)
          this.name = "BillingOverrideWriteError"
        }
      },
      replaceBillingOverrideLine: replaceBillingOverrideLineMock,
      resetBillingOverrideLine: resetBillingOverrideLineMock,
    },
  })
  await mock.module!("@/lib/data/readApprovals", {
    namedExports: {
      readMbaLineApprovals: readMbaLineApprovalsMock,
    },
  })
  await mock.module!("@/lib/data/writeApprovals", {
    namedExports: {
      writeMbaLineApprovals: writeMbaLineApprovalsMock,
    },
  })
  await mock.module!("@/db", {
    namedExports: {
      getDb: () => ({ execute: dbExecuteMock }),
      schema: {},
    },
  })
}

function allowOwnMba(ownMba: string) {
  checkClientMbaAccessMock.mock.mockImplementation(async (_req, mba) => {
    if (String(mba).toLowerCase() === ownMba.toLowerCase()) {
      return { ok: true, isClient: true }
    }
    return {
      ok: false,
      response: NextResponse.json({ error: "forbidden" }, { status: 403 }),
    }
  })
}

function allowAdmin() {
  checkClientMbaAccessMock.mock.mockImplementation(async () => ({
    ok: true,
    isClient: false,
  }))
}

function forbidAll() {
  checkClientMbaAccessMock.mock.mockImplementation(async () => ({
    ok: false,
    response: NextResponse.json({ error: "forbidden" }, { status: 403 }),
  }))
}

const replaceBody = {
  media_plan_version_id: 42,
  mba_number: "hema001",
  line_item_id: "hema001SE1",
  component: "media",
  months: [{ month: "2026-01", amount: 100 }],
  date_basis: "billing",
}

const resetBody = {
  media_plan_version_id: 42,
  mba_number: "hema001",
  line_item_id: "hema001SE1",
  component: "media",
}

const refetchAnomalyBody = {
  versionId: 42,
  mba: "hema001",
  reason: "empty_after_persist",
  replacedMedia: 1,
  replacedFee: 0,
  reset: 0,
}

const workingDedupeBody = {
  versionId: 42,
  mba: "hema001",
  collapses: [
    {
      mediaKey: "search",
      monthYear: "2026-01",
      canonicalId: "hema001::SE1",
      keptId: "hema001SE1",
      droppedIds: ["hema001SE1-dup"],
    },
  ],
}

test("GET /api/billing-overrides — client foreign version MBA → 403; read not called", { skip }, async () => {
  resolveMbaNumberForVersionIdMock.mock.resetCalls()
  resolveMbaNumberForVersionIdMock.mock.mockImplementation(async () => "hema001")
  readBillingOverridesForVersionMock.mock.resetCalls()
  forbidAll()

  const { GET } = await import("../../../app/api/billing-overrides/route.js")
  const res = await GET(
    new NextRequest("http://localhost/api/billing-overrides?media_plan_version_id=99")
  )
  assert.equal(res.status, 403)
  assert.equal(readBillingOverridesForVersionMock.mock.calls.length, 0)
  assert.equal(checkClientMbaAccessMock.mock.calls[0]!.arguments[1], "hema001")
})

test("GET /api/billing-overrides — client own MBA → 200; admin foreign → 200", { skip }, async () => {
  resolveMbaNumberForVersionIdMock.mock.mockImplementation(async () => "BICAU002")
  readBillingOverridesForVersionMock.mock.resetCalls()
  allowOwnMba("BICAU002")

  const { GET } = await import("../../../app/api/billing-overrides/route.js")
  const own = await GET(
    new NextRequest("http://localhost/api/billing-overrides?media_plan_version_id=42")
  )
  assert.equal(own.status, 200)
  assert.equal(readBillingOverridesForVersionMock.mock.calls.length, 1)
  const ownBody = await own.json()
  assert.equal(Array.isArray(ownBody.overrides), true)

  resolveMbaNumberForVersionIdMock.mock.mockImplementation(async () => "hema001")
  readBillingOverridesForVersionMock.mock.resetCalls()
  allowAdmin()
  const admin = await GET(
    new NextRequest("http://localhost/api/billing-overrides?media_plan_version_id=99")
  )
  assert.equal(admin.status, 200)
  assert.equal(readBillingOverridesForVersionMock.mock.calls.length, 1)
})

test("POST replace_line — client foreign MBA → 403; write not called", { skip }, async () => {
  replaceBillingOverrideLineMock.mock.resetCalls()
  forbidAll()

  const { POST } = await import("../../../app/api/billing-overrides/replace_line/route.js")
  const res = await POST(
    new NextRequest("http://localhost/api/billing-overrides/replace_line", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(replaceBody),
    })
  )
  assert.equal(res.status, 403)
  assert.equal(replaceBillingOverrideLineMock.mock.calls.length, 0)
})

test("POST replace_line — staff gate passed: own MBA → 200; unscoped → 200", { skip }, async () => {
  replaceBillingOverrideLineMock.mock.resetCalls()
  allowOwnMba("BICAU002")

  const { POST } = await import("../../../app/api/billing-overrides/replace_line/route.js")
  const own = await POST(
    new NextRequest("http://localhost/api/billing-overrides/replace_line", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...replaceBody, mba_number: "BICAU002", line_item_id: "BICAU002SE1" }),
    })
  )
  assert.equal(own.status, 200)
  assert.equal(replaceBillingOverrideLineMock.mock.calls.length, 1)

  replaceBillingOverrideLineMock.mock.resetCalls()
  allowAdmin()
  const admin = await POST(
    new NextRequest("http://localhost/api/billing-overrides/replace_line", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(replaceBody),
    })
  )
  assert.equal(admin.status, 200)
  assert.equal(replaceBillingOverrideLineMock.mock.calls.length, 1)
})

test("POST reset_line — client foreign MBA → 403; write not called", { skip }, async () => {
  resetBillingOverrideLineMock.mock.resetCalls()
  forbidAll()

  const { POST } = await import("../../../app/api/billing-overrides/reset_line/route.js")
  const res = await POST(
    new NextRequest("http://localhost/api/billing-overrides/reset_line", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(resetBody),
    })
  )
  assert.equal(res.status, 403)
  assert.equal(resetBillingOverrideLineMock.mock.calls.length, 0)
})

test("POST reset_line — staff gate passed: own MBA → 200; unscoped → 200", { skip }, async () => {
  resetBillingOverrideLineMock.mock.resetCalls()
  allowOwnMba("BICAU002")

  const { POST } = await import("../../../app/api/billing-overrides/reset_line/route.js")
  const own = await POST(
    new NextRequest("http://localhost/api/billing-overrides/reset_line", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...resetBody, mba_number: "BICAU002", line_item_id: "BICAU002SE1" }),
    })
  )
  assert.equal(own.status, 200)
  assert.equal(resetBillingOverrideLineMock.mock.calls.length, 1)

  resetBillingOverrideLineMock.mock.resetCalls()
  allowAdmin()
  const admin = await POST(
    new NextRequest("http://localhost/api/billing-overrides/reset_line", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(resetBody),
    })
  )
  assert.equal(admin.status, 200)
  assert.equal(resetBillingOverrideLineMock.mock.calls.length, 1)
})

test("POST refetch-anomaly — client foreign MBA → 403; notify not written", { skip }, async () => {
  dbExecuteMock.mock.resetCalls()
  forbidAll()

  const { POST } = await import(
    "../../../app/api/billing-overrides/refetch-anomaly/route.js"
  )
  const res = await POST(
    new NextRequest("http://localhost/api/billing-overrides/refetch-anomaly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(refetchAnomalyBody),
    })
  )
  assert.equal(res.status, 403)
  assert.equal(dbExecuteMock.mock.calls.length, 0)
})

test("POST refetch-anomaly — staff gate passed: own MBA → 200; unscoped → 200", { skip }, async () => {
  dbExecuteMock.mock.resetCalls()
  allowOwnMba("BICAU002")

  const { POST } = await import(
    "../../../app/api/billing-overrides/refetch-anomaly/route.js"
  )
  const own = await POST(
    new NextRequest("http://localhost/api/billing-overrides/refetch-anomaly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...refetchAnomalyBody, mba: "BICAU002" }),
    })
  )
  assert.equal(own.status, 200)
  const ownBody = await own.json()
  assert.equal(ownBody.ok, true)

  dbExecuteMock.mock.resetCalls()
  allowAdmin()
  const admin = await POST(
    new NextRequest("http://localhost/api/billing-overrides/refetch-anomaly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(refetchAnomalyBody),
    })
  )
  assert.equal(admin.status, 200)
})

test("POST working-dedupe-anomaly — client foreign MBA → 403; notify not written", { skip }, async () => {
  dbExecuteMock.mock.resetCalls()
  forbidAll()

  const { POST } = await import(
    "../../../app/api/billing-overrides/working-dedupe-anomaly/route.js"
  )
  const res = await POST(
    new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workingDedupeBody),
    })
  )
  assert.equal(res.status, 403)
  assert.equal(dbExecuteMock.mock.calls.length, 0)
})

test("POST working-dedupe-anomaly — staff gate passed: own MBA → 200; unscoped → 200", { skip }, async () => {
  allowOwnMba("BICAU002")

  const { POST } = await import(
    "../../../app/api/billing-overrides/working-dedupe-anomaly/route.js"
  )
  const own = await POST(
    new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...workingDedupeBody, mba: "BICAU002" }),
    })
  )
  assert.equal(own.status, 200)

  allowAdmin()
  const admin = await POST(
    new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(workingDedupeBody),
    })
  )
  assert.equal(admin.status, 200)
})

const aliasReconcileBody = {
  kind: "working_billing_alias_reconcile",
  versionId: 42,
  mba: "hema001",
  source: "merge",
  aliasAdoptions: [
    { mediaKey: "digiDisplay", fromId: "hema001ML4", toId: "billing-digiDisplay::hema001DD4", months: ["May 2026"] },
  ],
  placeholderSkips: [],
}

test("POST working-dedupe-anomaly alias reconcile (B20): client foreign MBA → 403; notify not written", { skip }, async () => {
  dbExecuteMock.mock.resetCalls()
  forbidAll()

  const { POST } = await import(
    "../../../app/api/billing-overrides/working-dedupe-anomaly/route.js"
  )
  const res = await POST(
    new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(aliasReconcileBody),
    })
  )
  assert.equal(res.status, 403)
  assert.equal(dbExecuteMock.mock.calls.length, 0)
})

test("POST working-dedupe-anomaly alias reconcile (B20): own MBA writes the new kind; empty body 400", { skip }, async () => {
  const prev = process.env.DATABASE_URL
  process.env.DATABASE_URL = "postgres://test"
  try {
    dbExecuteMock.mock.resetCalls()
    allowOwnMba("BICAU002")
    const { POST } = await import(
      "../../../app/api/billing-overrides/working-dedupe-anomaly/route.js"
    )
    const own = await POST(
      new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...aliasReconcileBody, mba: "BICAU002" }),
      })
    )
    assert.equal(own.status, 200)
    assert.equal(dbExecuteMock.mock.calls.length, 1)
    const query = (dbExecuteMock.mock.calls[0] as unknown as { arguments: unknown[] }).arguments[0]
    const flat = JSON.stringify(query)
    assert.match(flat, /working_billing_alias_reconcile/)
    assert.doesNotMatch(flat, /working_billing_canonical_dedupe/)
    assert.match(flat, /hema001ML4/)

    const empty = await POST(
      new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...aliasReconcileBody, mba: "BICAU002", aliasAdoptions: [] }),
      })
    )
    assert.equal(empty.status, 400)
    assert.equal(dbExecuteMock.mock.calls.length, 1)

    // B20 ghost-row guard: saved pairs alone are accepted under the same kind.
    const saved = await POST(
      new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...aliasReconcileBody,
          mba: "BICAU002",
          source: "saved",
          aliasAdoptions: [],
          savedPairs: [
            {
              mediaKey: "ooh",
              oldId: "BICAU002ML1",
              currentId: "BICAU002OH1",
              months: [{ monthYear: "June 2026", oldAmount: 10, currentAmount: 10 }],
              oldTotal: 10,
            },
          ],
        }),
      })
    )
    assert.equal(saved.status, 200)
    assert.equal(dbExecuteMock.mock.calls.length, 2)
    const savedFlat = JSON.stringify((dbExecuteMock.mock.calls[1] as unknown as { arguments: unknown[] }).arguments[0])
    assert.match(savedFlat, /working_billing_alias_reconcile/)
    assert.match(savedFlat, /BICAU002ML1/)
    assert.match(savedFlat, /\\"source\\":\\"saved\\"/)

    // The dedupe body still writes its own kind.
    const dedupe = await POST(
      new NextRequest("http://localhost/api/billing-overrides/working-dedupe-anomaly", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...workingDedupeBody, mba: "BICAU002" }),
      })
    )
    assert.equal(dedupe.status, 200)
    assert.match(
      JSON.stringify((dbExecuteMock.mock.calls[2] as unknown as { arguments: unknown[] }).arguments[0]),
      /working_billing_canonical_dedupe/
    )
  } finally {
    if (prev === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = prev
  }
})

test("GET /api/mba-line-approvals — client foreign MBA → 403; read not called", { skip }, async () => {
  readMbaLineApprovalsMock.mock.resetCalls()
  forbidAll()

  const { GET } = await import("../../../app/api/mba-line-approvals/route.js")
  const res = await GET(
    new NextRequest(
      "http://localhost/api/mba-line-approvals?mba_number=hema001&media_plan_version=1"
    )
  )
  assert.equal(res.status, 403)
  assert.equal(readMbaLineApprovalsMock.mock.calls.length, 0)
})

test("GET /api/mba-line-approvals — client own MBA → 200; admin foreign → 200", { skip }, async () => {
  readMbaLineApprovalsMock.mock.resetCalls()
  allowOwnMba("BICAU002")

  const { GET } = await import("../../../app/api/mba-line-approvals/route.js")
  const own = await GET(
    new NextRequest(
      "http://localhost/api/mba-line-approvals?mba_number=BICAU002&media_plan_version=1"
    )
  )
  assert.equal(own.status, 200)
  assert.equal(readMbaLineApprovalsMock.mock.calls.length, 1)

  readMbaLineApprovalsMock.mock.resetCalls()
  allowAdmin()
  const admin = await GET(
    new NextRequest(
      "http://localhost/api/mba-line-approvals?mba_number=hema001&media_plan_version=1"
    )
  )
  assert.equal(admin.status, 200)
  assert.equal(readMbaLineApprovalsMock.mock.calls.length, 1)
})

test("PATCH /api/mba-line-approvals — client foreign MBA → 403; write not called", { skip }, async () => {
  writeMbaLineApprovalsMock.mock.resetCalls()
  forbidAll()

  const { PATCH } = await import("../../../app/api/mba-line-approvals/route.js")
  const res = await PATCH(
    new NextRequest("http://localhost/api/mba-line-approvals", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mba_number: "hema001",
        media_plan_version: 1,
        lines: [{ line_item_id: "hema001SE1", media_type: "search", approved: false }],
      }),
    })
  )
  assert.equal(res.status, 403)
  assert.equal(writeMbaLineApprovalsMock.mock.calls.length, 0)
})

test("PATCH /api/mba-line-approvals — staff gate passed: own MBA → 200; unscoped → 200", { skip }, async () => {
  writeMbaLineApprovalsMock.mock.resetCalls()
  allowOwnMba("BICAU002")

  const { PATCH } = await import("../../../app/api/mba-line-approvals/route.js")
  const own = await PATCH(
    new NextRequest("http://localhost/api/mba-line-approvals", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mba_number: "BICAU002",
        media_plan_version: 1,
        lines: [{ line_item_id: "BICAU002SE1", media_type: "search", approved: true }],
      }),
    })
  )
  assert.equal(own.status, 200)
  assert.equal(writeMbaLineApprovalsMock.mock.calls.length, 1)

  writeMbaLineApprovalsMock.mock.resetCalls()
  allowAdmin()
  const admin = await PATCH(
    new NextRequest("http://localhost/api/mba-line-approvals", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mba_number: "hema001",
        media_plan_version: 1,
        lines: [{ line_item_id: "hema001SE1", media_type: "search", approved: false }],
      }),
    })
  )
  assert.equal(admin.status, 200)
  assert.equal(writeMbaLineApprovalsMock.mock.calls.length, 1)
})

test("billing writes refuse a non-staff session before any tenant check or write", { skip }, async () => {
  financeAdminAllowed = false
  try {
    checkClientMbaAccessMock.mock.resetCalls()
    replaceBillingOverrideLineMock.mock.resetCalls()
    resetBillingOverrideLineMock.mock.resetCalls()
    writeMbaLineApprovalsMock.mock.resetCalls()
    dbExecuteMock.mock.resetCalls()
    allowAdmin()
    const post = (path: string, body: unknown, method = "POST") =>
      new NextRequest(`http://localhost${path}`, {
        method,
        body: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      })
    const replace = await import("../../../app/api/billing-overrides/replace_line/route.js")
    const reset = await import("../../../app/api/billing-overrides/reset_line/route.js")
    const refetch = await import("../../../app/api/billing-overrides/refetch-anomaly/route.js")
    const dedupe = await import("../../../app/api/billing-overrides/working-dedupe-anomaly/route.js")
    const approvals = await import("../../../app/api/mba-line-approvals/route.js")
    const results = [
      await replace.POST(post("/api/billing-overrides/replace_line", replaceBody)),
      await reset.POST(post("/api/billing-overrides/reset_line", resetBody)),
      await refetch.POST(post("/api/billing-overrides/refetch-anomaly", refetchAnomalyBody)),
      await dedupe.POST(post("/api/billing-overrides/working-dedupe-anomaly", workingDedupeBody)),
      await approvals.PATCH(
        post("/api/mba-line-approvals", { mba_number: "hema001", media_plan_version: 42, lines: [] }, "PATCH")
      ),
    ]
    assert.deepEqual(results.map((r) => r.status), [403, 403, 403, 403, 403])
    assert.equal(checkClientMbaAccessMock.mock.calls.length, 0)
    assert.equal(replaceBillingOverrideLineMock.mock.calls.length, 0)
    assert.equal(resetBillingOverrideLineMock.mock.calls.length, 0)
    assert.equal(writeMbaLineApprovalsMock.mock.calls.length, 0)
    assert.equal(dbExecuteMock.mock.calls.length, 0)
  } finally {
    financeAdminAllowed = true
  }
})
