import { NextRequest, NextResponse } from "next/server"
import { auth0 } from "@/lib/auth0"
import { checkClientMbaAccess } from "@/lib/auth/checkClientMbaAccess"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { getById, XanoCreativeAssetError } from "@/lib/creative/xanoCreativeAssets"
import {
  inlineSafeCreativeMime,
  isCreativeBlobForMba,
  UNTRUSTED_FILE_HEADERS,
} from "@/lib/creative/blobOwnership"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

function escapeDispositionFilename(name: string): string {
  return name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

function parseId(raw: string): number | null {
  const id = Number(raw)
  if (!Number.isFinite(id) || id <= 0) return null
  return id
}

function xanoErrorResponse(error: unknown): NextResponse {
  if (error instanceof XanoCreativeAssetError) {
    if (error.status === 401) {
      return NextResponse.json({ error: "Xano unauthorized" }, { status: 401 })
    }
    return NextResponse.json({ error: error.message }, { status: 502 })
  }
  console.error("GET /api/creative-assets/[id]/download:", error)
  return NextResponse.json({ error: "Internal server error" }, { status: 500 })
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth0.getSession(request)
    if (!session?.user) {
      return NextResponse.json({ error: "unauthorised" }, { status: 401 })
    }

    const { id: idRaw } = await params
    const id = parseId(idRaw)
    if (!id) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 })
    }

    const row = await getById(id)
    if (!row) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    // SEC-G: all roles through checkClientMbaAccess (admin unscoped in helper).
    const access = await checkClientMbaAccess(request, row.mba_number)
    if (!access.ok) return access.response

    // SEC-A: never read a blob outside the row's own campaign folder.
    if (!isCreativeBlobForMba(row, row.mba_number)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    const blobResult = await getPrivateBlob(row.blob_url)
    if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
      return NextResponse.json({ error: "Blob not found" }, { status: 404 })
    }

    const filename = escapeDispositionFilename(row.original_filename)
    // Inline only raster images and plain video; everything else downloads and
    // is sandboxed, so an uploaded SVG or HTML file can never run as a page here.
    const inlineType = inlineSafeCreativeMime(row.mime_type)
    const contentType = inlineType ?? (row.mime_type || blobResult.blob.contentType || "application/octet-stream")
    const disposition = inlineType ? "inline" : "attachment"

    const headers: Record<string, string> = {
      ...UNTRUSTED_FILE_HEADERS,
      "Content-Type": contentType,
      "Content-Disposition": `${disposition}; filename="${filename}"`,
    }
    const size = blobResult.blob.size
    if (typeof size === "number" && Number.isFinite(size) && size >= 0) {
      headers["Content-Length"] = String(size)
    }

    return new NextResponse(blobResult.stream, {
      status: 200,
      headers,
    })
  } catch (error) {
    return xanoErrorResponse(error)
  }
}
