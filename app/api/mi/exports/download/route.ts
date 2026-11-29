import { NextRequest, NextResponse } from "next/server"
import { BlobNotFoundError } from "@vercel/blob"
import { auth0 } from "@/lib/auth0"
import { checkClientMbaAccess } from "@/lib/auth/checkClientMbaAccess"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { exportAudienceFor, filterWorkbookBufferForAudience } from "@/lib/docs/exportSheetVisibility"
import { isFeatureOn } from "@/lib/features/server"
import { MI_SHEET_AUDIENCES } from "@/lib/specs/miWorkbookSheets"
import { parseMiExportPath } from "@/lib/specs/parseMiExportPath"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

function escapeDispositionFilename(name: string): string {
  return name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

function filenameFromPathname(pathname: string): string {
  const base = pathname.split("/").pop()?.trim()
  return base && base.length > 0 ? base : "mi-export.xlsx"
}

export async function GET(request: NextRequest) {
  try {
    const session = await auth0.getSession(request)
    if (!session?.user) {
      return NextResponse.json({ error: "unauthorised" }, { status: 401 })
    }

    const pathParam = request.nextUrl.searchParams.get("path")
    if (!pathParam) {
      return NextResponse.json({ error: "path is required" }, { status: 400 })
    }

    const parsed = parseMiExportPath(pathParam)
    if (!parsed) {
      return NextResponse.json({ error: "Invalid path" }, { status: 400 })
    }

    // Every caller: admin passes unscoped, anyone else needs this MBA (C-413).
    const access = await checkClientMbaAccess(request, parsed.mba)
    if (!access.ok) return access.response

    // Authenticated server-side read (fresh each click) — stream as attachment
    // so the chat UI can download without navigating the edit page away.
    const blobResult = await getPrivateBlob(parsed.pathname)
    if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
      return NextResponse.json({ error: "Blob not found" }, { status: 404 })
    }

    const filename = escapeDispositionFilename(filenameFromPathname(parsed.pathname))
    const contentType = blobResult.blob.contentType || XLSX_CONTENT_TYPE

    const headers = {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
    }
    const audience = exportAudienceFor(access)
    if (
      audience === "internal" ||
      !parsed.pathname.toLowerCase().endsWith(".xlsx") ||
      !(await isFeatureOn("export_sheet_visibility"))
    ) {
      return new NextResponse(blobResult.stream, { status: 200, headers })
    }
    // S15 / C-411: a client gets only the MI sheets in the MI map.
    const filtered = await filterWorkbookBufferForAudience(
      Buffer.from(await new Response(blobResult.stream).arrayBuffer()),
      audience,
      MI_SHEET_AUDIENCES,
    )
    return new NextResponse(new Uint8Array(filtered), {
      status: 200,
      headers: { ...headers, "Content-Length": String(filtered.byteLength) },
    })
  } catch (error) {
    if (error instanceof BlobNotFoundError) {
      return NextResponse.json({ error: "Blob not found" }, { status: 404 })
    }
    console.error("GET /api/mi/exports/download:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
