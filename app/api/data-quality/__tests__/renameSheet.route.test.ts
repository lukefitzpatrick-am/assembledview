/** Phase 4 rename sheet route: admin only, switch off 404, bad source or account 400, one account's file, ids as text cells. */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import ExcelJS from "exceljs"
import { NextRequest, NextResponse } from "next/server"

import { mockModuleSkip } from "@/lib/test/mockModuleHarness"
import type { RenameItem } from "@/lib/dataQuality/renameSheets"

const skip = mockModuleSkip()

type Gate = { session: { user: { email?: string } }; roles: string[] } | { response: NextResponse }
const requireRoleMock = mock.fn(async (_req: unknown, _roles: unknown): Promise<Gate> => ({ session: { user: { email: "a@am.test" } }, roles: ["admin"] }))
let switchOn = true
const target = (id: string, group: string) => ({ id, name: "Socia", newName: "Socia-they001sm1", campaignId: "120210000000000001", campaignName: "The Y", siteId: null, siteName: null, group, groupName: `Ad account ${group}` })
const ITEMS: RenameItem[] = [
  { platformEntityId: "1", name: "socia", lineItemId: "they001sm1", account: null, lastDate: "2026-12-14", spend: 5, byHand: false, targets: [target("120210000000000099", "55")] },
  { platformEntityId: "2", name: "other", lineItemId: "they001sm2", account: null, lastDate: "2026-12-14", spend: 5, byHand: false, targets: [target("2", "66")] },
]
const readMock = mock.fn(async (_source: string, _query: unknown) => ITEMS)

if (typeof mock.module === "function") {
  await mock.module("@/lib/requireRole", { namedExports: { requireRole: requireRoleMock } })
  await mock.module("@/lib/features/server", { namedExports: { isFeatureOn: async () => switchOn } })
  await mock.module("@/lib/dataQuality/renameSheets.server", { namedExports: { readRenameItems: readMock } })
  await mock.module("@/lib/snowflake/query", { namedExports: { querySnowflake: async () => [] } })
}

const { GET } = await import("../rename-sheet/route")
const get = (qs: string) => new NextRequest(`http://localhost/api/data-quality/rename-sheet?${qs}`)

test("a client gets 403 and nothing is read", { skip }, async () => {
  requireRoleMock.mock.mockImplementationOnce(async () => ({ response: NextResponse.json({}, { status: 403 }) }))
  assert.equal((await GET(get("source=meta"))).status, 403)
  assert.equal(readMock.mock.callCount(), 0)
  assert.deepEqual(requireRoleMock.mock.calls[0]!.arguments[1], ["admin"])
})

test("switch off: 404; an unknown source or a bad account: 400", { skip }, async () => {
  switchOn = false
  try {
    assert.equal((await GET(get("source=meta"))).status, 404)
  } finally {
    switchOn = true
  }
  assert.equal((await GET(get("source=tiktok"))).status, 400)
  assert.equal((await GET(get("source=meta&group=1;drop"))).status, 400)
  assert.equal(readMock.mock.callCount(), 0)
})

test("JSON for the panel; the file holds one account, ids as text so Excel keeps every digit", { skip }, async () => {
  const json = (await (await GET(get("source=meta&format=json"))).json()) as { items: RenameItem[] }
  assert.equal(json.items.length, 2)
  const res = await GET(get("source=meta&group=55"))
  assert.match(res.headers.get("content-disposition") ?? "", /rename-meta-ad-sets-55-/)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as unknown as ArrayBuffer)
  const ws = wb.getWorksheet("Ads Manager Template")!
  assert.equal(ws.rowCount, 2)
  assert.deepEqual((ws.getRow(2).values as unknown[]).slice(1), ["120210000000000001", "The Y", "120210000000000099", "Socia-they001sm1"])
  const dv = await GET(get("source=dv360"))
  assert.match(dv.headers.get("content-type") ?? "", /text\/csv/)
  assert.equal(await dv.text(), "Line Item Id,Name\r\n120210000000000099,Socia-they001sm1\r\n2,Socia-they001sm1\r\n")
})
