import ExcelJS from "exceljs"
import { NextRequest, NextResponse } from "next/server"

import { isRenameSource, renameSheet, renameSheetCsv } from "@/lib/dataQuality/renameSheets"
import { readRenameItems } from "@/lib/dataQuality/renameSheets.server"
import { isFeatureOn } from "@/lib/features/server"
import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
import { requireRole } from "@/lib/requireRole"
import { querySnowflake } from "@/lib/snowflake/query"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Data quality > Sources rename sheets (phase 4, Q471-479). Read only: the
 * warehouse read, then JSON for the panel (`format=json`) or the file to
 * import into the platform. Nothing is sent to a platform. Admins only, any
 * admin (Q465). Switch `data_quality_queue` off: 404.
 * `?source=google_ads|meta|cm360|dv360&group=<account id>`: one file per
 * account (Google customer, Meta ad account, CM360 campaign, DV360 advertiser).
 */
export async function GET(request: NextRequest) {
  const admin = await requireRole(request, ["admin"])
  if ("response" in admin) return admin.response
  if (!(await isFeatureOn("data_quality_queue"))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 })
  }
  const params = request.nextUrl.searchParams
  const source = params.get("source")
  if (!isRenameSource(source)) return NextResponse.json({ error: "unknown_source" }, { status: 400 })
  const group = params.get("group")?.trim() || null
  if (group && !/^\d{1,20}$/.test(group)) return NextResponse.json({ error: "bad_group" }, { status: 400 })

  let items
  try {
    items = await readRenameItems(source, (sql, binds, options) => querySnowflake(sql, binds, { ...options, timeoutMs: 45_000 }))
  } catch (err) {
    console.error("[api/data-quality/rename-sheet] read failed", source, err)
    return NextResponse.json({ error: "internal_error" }, { status: 500 })
  }
  if (params.get("format") === "json") return NextResponse.json({ source, items })

  const sheet = renameSheet(source, items, group)
  if (sheet.kind === "csv") {
    return new NextResponse(renameSheetCsv(sheet), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        ...FILE_RESPONSE_HEADERS,
        "Content-Disposition": contentDisposition("attachment", sheet.filename),
        "Cache-Control": "no-store",
      },
    })
  }
  const workbook = new ExcelJS.Workbook()
  const ws = workbook.addWorksheet(sheet.sheetName)
  ws.addRow(sheet.headers)
  // Ids stay text: Meta ids pass 2^53 and Excel would round them.
  for (const row of sheet.rows) ws.addRow(row).eachCell((cell) => { cell.numFmt = "@" })
  ws.columns.forEach((col, i) => { col.width = Math.min(60, Math.max(14, ...sheet.rows.map((r) => (r[i] ?? "").length + 2))) })
  return new NextResponse(await workbook.xlsx.writeBuffer(), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ...FILE_RESPONSE_HEADERS,
      "Content-Disposition": contentDisposition("attachment", sheet.filename),
      "Cache-Control": "no-store",
    },
  })
}
