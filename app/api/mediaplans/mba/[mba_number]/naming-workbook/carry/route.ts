import { NextRequest, NextResponse } from "next/server"

import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
import { invalidMbaNumberResponse, parseMbaNumber } from "@/lib/mediaplan/mbaNumber"
import { requireRole } from "@/lib/requireRole"
import { and, eq, isNotNull, sql } from "drizzle-orm"

import { getDb } from "@/db"
import * as schema from "@/db/schema"
import { assertXlsxWithin, ZipLimitError } from "@/lib/security/zipLimits"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120

// Vercel refuses request bodies past 4.5 MB; a naming workbook is well under 1 MB.
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
const UNZIPPED = 15 * 1024 * 1024

/** The plan's published version number: the pointer, stamped published. null when none. */
async function publishedVersionNumber(mbaNumber: string): Promise<number | null> {
  const [row] = await getDb()
    .select({ versionNumber: schema.mediaPlanVersions.versionNumber })
    .from(schema.mediaPlanMasters)
    .innerJoin(schema.mediaPlanVersions, eq(schema.mediaPlanVersions.id, schema.mediaPlanMasters.publishedVersionId))
    .where(and(sql`lower(${schema.mediaPlanMasters.mbaNumber}) = ${mbaNumber}`, isNotNull(schema.mediaPlanVersions.publishedAt)))
    .limit(1)
  return row ? Number(row.versionNumber) : null
}

/**
 * Pack 2 (Q803): the trader drops their last naming workbook on the
 * trafficking page and gets this version's workbook back with their rows
 * carried over and a Changes tab. Reads the file once, stores nothing.
 * Staff only: admin, and never a client.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ mba_number: string }> }) {
  const mbaNumber = parseMbaNumber((await params).mba_number)?.toLowerCase()
  if (!mbaNumber) return invalidMbaNumberResponse()
  const auth = await requireRole(request, ["admin"])
  if ("response" in auth) return auth.response
  if (auth.roles.includes("client")) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  if (Number(request.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "That file is over 4 MB, too big for a naming workbook." }, { status: 413 })
  }
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: "Send the workbook as a file upload." }, { status: 400 })
  }
  const file = form.get("file")
  if (!(file instanceof File) || !/\.xlsx$/i.test(file.name)) {
    return NextResponse.json({ error: "Drop the .xlsx naming workbook you last used." }, { status: 400 })
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "That file is over 4 MB, too big for a naming workbook." }, { status: 413 })
  }

  try {
    const versionNumber = await publishedVersionNumber(mbaNumber)
    if (!versionNumber) return NextResponse.json({ error: "Publish the plan first: the build carries to the published version." }, { status: 409 })
    const bytes = Buffer.from(await file.arrayBuffer())
    await assertXlsxWithin(bytes, { maxTotalBytes: UNZIPPED, maxEntryBytes: UNZIPPED, maxEntries: 500 })
    const ExcelJS = (await import("exceljs")).default
    const old = new ExcelJS.Workbook()
    await old.xlsx.load(bytes as unknown as import("exceljs").Buffer)

    const { readNamingBuild, NamingBuildError } = await import("@/lib/naming/carryNamingBuild")
    let carry
    try {
      carry = readNamingBuild(old)
    } catch (err) {
      if (err instanceof NamingBuildError) return NextResponse.json({ error: err.message }, { status: 422 })
      throw err
    }
    if (!carry.mba) return NextResponse.json({ error: "That workbook has no MBA on its Input sheet." }, { status: 422 })
    if (carry.mba !== mbaNumber) {
      return NextResponse.json({ error: `That workbook is for ${carry.mba}, not ${mbaNumber}.` }, { status: 422 })
    }

    const { buildSavedNamingWorkbook } = await import("@/lib/naming/savedNamingWorkbook")
    const built = await buildSavedNamingWorkbook({ mba: mbaNumber, versionNumber, useAva: true, carry })
    if (!built) return NextResponse.json({ error: "This version has no digital lines to name." }, { status: 404 })

    return new NextResponse(new Uint8Array(built.buffer as ArrayBuffer), {
      headers: {
        ...FILE_RESPONSE_HEADERS,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": contentDisposition("attachment", built.filename),
        "Cache-Control": "no-store",
      },
    })
  } catch (err) {
    if (err instanceof ZipLimitError) {
      return NextResponse.json({ error: "That file unpacks too large to be a naming workbook." }, { status: 413 })
    }
    console.error("[api/mediaplans/naming-workbook/carry] failed", err)
    return NextResponse.json({ error: "Could not read that workbook. Is it the AV naming workbook?" }, { status: 422 })
  }
}
