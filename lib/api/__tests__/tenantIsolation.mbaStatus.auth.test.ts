/**
 * CS-B — PATCH /api/mediaplans/mba/[mba_number]/status
 * Staff only (SEC-B, C-449): parseMbaNumber + requireRole(["admin"]), like the
 * sibling plan PATCH (C-302).
 * Requires Node 22+ with `--experimental-test-module-mocks`.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

let staff = true
const requireRoleMock = mock.fn(async (_req: unknown, _roles: unknown) =>
  staff
    ? { session: { user: {} }, roles: ["admin"], clientSlug: null, grantedByAllowlist: false }
    : { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) }
)

const writeCampaignStatusMock = mock.fn(
  async (_mba: string, status: string) => ({ mbaNumber: "hema001", status })
)

if (supportsMockModule()) {
  await mock.module!("@/lib/requireRole", {
    namedExports: {
      requireRole: requireRoleMock,
    },
  })
  await mock.module!("@/lib/data/writeCampaignStatus", {
    namedExports: {
      writeCampaignStatus: writeCampaignStatusMock,
      CampaignStatusWriteError: class CampaignStatusWriteError extends Error {
        constructor(
          public readonly code: string,
          message: string
        ) {
          super(message)
          this.name = "CampaignStatusWriteError"
        }
      },
    },
  })
}

function patchRequest(mba: string, body: unknown) {
  return new NextRequest(`http://localhost/api/mediaplans/mba/${mba}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

test("PATCH mba status — a non-staff session is refused before any write", { skip }, async () => {
  requireRoleMock.mock.resetCalls()
  writeCampaignStatusMock.mock.resetCalls()
  staff = false
  try {
    const { PATCH } = await import(
      "../../../app/api/mediaplans/mba/[mba_number]/status/route.js"
    )
    const res = await PATCH(patchRequest("hema001", { status: "booked" }), {
      params: Promise.resolve({ mba_number: "hema001" }),
    })
    assert.equal(res.status, 403)
    assert.deepEqual(requireRoleMock.mock.calls[0]!.arguments[1], ["admin"])
    assert.equal(writeCampaignStatusMock.mock.calls.length, 0)
  } finally {
    staff = true
  }
})

test("PATCH mba status — staff writes", { skip }, async () => {
  writeCampaignStatusMock.mock.resetCalls()
  writeCampaignStatusMock.mock.mockImplementation(async (_mba, status) => ({
    mbaNumber: "hema001",
    status,
  }))

  const { PATCH } = await import(
    "../../../app/api/mediaplans/mba/[mba_number]/status/route.js"
  )
  const res = await PATCH(patchRequest("hema001", { status: "booked" }), {
    params: Promise.resolve({ mba_number: "hema001" }),
  })
  assert.equal(res.status, 200)
  assert.equal(writeCampaignStatusMock.mock.calls.length, 1)
  assert.equal(writeCampaignStatusMock.mock.calls[0]!.arguments[0], "hema001")
  assert.equal(writeCampaignStatusMock.mock.calls[0]!.arguments[1], "booked")
})

test("PATCH mba status — rejects a value outside SELECTABLE_CAMPAIGN_STATUSES", { skip }, async () => {
  writeCampaignStatusMock.mock.resetCalls()

  const { PATCH } = await import(
    "../../../app/api/mediaplans/mba/[mba_number]/status/route.js"
  )
  const res = await PATCH(patchRequest("hema001", { status: "draft" }), {
    params: Promise.resolve({ mba_number: "hema001" }),
  })
  assert.equal(res.status, 422)
  assert.equal(writeCampaignStatusMock.mock.calls.length, 0)
})
