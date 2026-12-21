import { NextRequest, NextResponse } from "next/server"
import { BlobNotFoundError } from "@vercel/blob"
import { auth0 } from "@/lib/auth0"
import { checkClientMbaAccess } from "@/lib/auth/checkClientMbaAccess"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { parseReportExportPath } from "@/lib/reports/parseReportExportPath"
import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

const PPTX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation"

function filenameFromPathname(pathname: string): string {
  const base = pathname.split("/").pop()?.trim()
  return base && base.length > 0 ? base : "performance-report.pptx"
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

    const parsed = parseReportExportPath(pathParam)
    if (!parsed) {
      return NextResponse.json({ error: "Invalid path" }, { status: 400 })
    }

    // Every caller: admin passes unscoped, anyone else needs this MBA (C-413).
    const access = await checkClientMbaAccess(request, parsed.mba)
    if (!access.ok) return access.response

    const blobResult = await getPrivateBlob(parsed.pathname)
    if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
      return NextResponse.json({ error: "Blob not found" }, { status: 404 })
    }

    const filename = filenameFromPathname(parsed.pathname)
    const contentType = blobResult.blob.contentType || PPTX_CONTENT_TYPE

    return new NextResponse(blobResult.stream, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        ...FILE_RESPONSE_HEADERS,
        "Content-Disposition": contentDisposition("attachment", filename),
      },
    })
  } catch (error) {
    if (error instanceof BlobNotFoundError) {
      return NextResponse.json({ error: "Blob not found" }, { status: 404 })
    }
    return apiErrorResponse(request, error, { action: "Download the report", saved: "read" })
  }
}
