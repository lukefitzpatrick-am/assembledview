/**
 * GET /api/mi/exports/download: with export_sheet_visibility on, a client gets
 * the stored MI workbook through the MI sheet map (C-411). Admin, the switch
 * off and non-xlsx files stream untouched. Requires Node 22+ module mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import ExcelJS from "exceljs"
import { NextRequest } from "next/server"

import { mockModuleSkip, supportsMockModule } from "../../../../../../lib/test/mockModuleHarness.js"

const skip = mockModuleSkip()

let access: { ok: true; isClient: boolean; isAdmin?: true } = { ok: true, isClient: true }
let switchOn = true
let bytes: Buffer = Buffer.alloc(0)

if (supportsMockModule()) {
  await mock.module!("@/lib/auth0", {
    namedExports: { auth0: { getSession: async () => ({ user: { email: "client@example.com" } }) } },
  })
  await mock.module!("@/lib/auth/checkClientMbaAccess", {
    namedExports: { checkClientMbaAccess: async () => access },
  })
  await mock.module!("@/lib/features/server", {
    namedExports: { isFeatureOn: async (key: string) => key === "export_sheet_visibility" && switchOn },
  })
  await mock.module!("@/lib/creative/getPrivateBlob", {
    namedExports: {
      getPrivateBlob: async () => ({
        statusCode: 200,
        stream: new Response(new Uint8Array(bytes)).body,
        blob: { contentType: "" },
      }),
    },
  })
}

async function miBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  for (const name of ["Cover", "Search", "Social", "Margin"]) workbook.addWorksheet(name).getCell(1, 1).value = name
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

async function sheetNames(res: Response): Promise<string[]> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await res.arrayBuffer())
  return workbook.worksheets.map((ws) => ws.name)
}

async function get(file: string) {
  const { GET } = await import("../route.js")
  const path = encodeURIComponent(`exports/mi/acme001/${file}`)
  return GET(new NextRequest(`http://localhost/api/mi/exports/download?path=${path}`))
}

test("a client gets every MI sheet and loses a sheet missing from the MI map", { skip }, async () => {
  access = { ok: true, isClient: true }
  switchOn = true
  bytes = await miBuffer()
  const res = await get("mi-abc.xlsx")
  assert.equal(res.status, 200)
  assert.deepEqual(await sheetNames(res), ["Cover", "Search", "Social"])
})

test("admin, the switch off, and a non-xlsx file stream the stored bytes", { skip }, async () => {
  bytes = await miBuffer()
  access = { ok: true, isClient: false, isAdmin: true }
  switchOn = true
  assert.deepEqual(await sheetNames(await get("mi-abc.xlsx")), ["Cover", "Search", "Social", "Margin"])

  access = { ok: true, isClient: true }
  switchOn = false
  assert.deepEqual(await sheetNames(await get("mi-abc.xlsx")), ["Cover", "Search", "Social", "Margin"])

  switchOn = true
  bytes = Buffer.from("%PDF-1.4")
  const pdf = await get("brief.pdf")
  assert.equal(pdf.status, 200)
  assert.equal(Buffer.from(await pdf.arrayBuffer()).toString(), "%PDF-1.4")
})
