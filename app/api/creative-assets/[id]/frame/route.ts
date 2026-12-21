import { NextRequest, NextResponse } from "next/server"

import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { getById, XanoCreativeAssetError } from "@/lib/creative/xanoCreativeAssets"
import { verifyFrameToken } from "@/lib/creative/liveMockup/frameSign"
import {
  inlineSafeCreativeMime,
  isCreativeBlobForMba,
  UNTRUSTED_FILE_HEADERS,
} from "@/lib/creative/blobOwnership"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

function parseId(raw: string): number | null {
  const id = Number(raw)
  if (!Number.isFinite(id) || id <= 0) return null
  return id
}

/**
 * GET /api/creative-assets/{id}/frame?exp=&sig=
 * Signed, time-boxed public frame URL for screenshot provider injection (no session).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: idRaw } = await params
    const id = parseId(idRaw)
    if (!id) {
      return NextResponse.json({ error: "invalid_id" }, { status: 400 })
    }

    const expRaw = request.nextUrl.searchParams.get("exp")
    const sig = request.nextUrl.searchParams.get("sig") ?? ""
    const exp = Number(expRaw)
    if (!verifyFrameToken(id, exp, sig)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 })
    }

    // Raster images and plain video only (never SVG), and only from the row's
    // own campaign folder (SEC-A).
    const row = await getById(id)
    const frameType = row ? inlineSafeCreativeMime(row.mime_type) : null
    if (!row || !frameType || !isCreativeBlobForMba(row, row.mba_number)) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }

    const blobResult = await getPrivateBlob(row.blob_url)
    if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }

    return new NextResponse(blobResult.stream, {
      status: 200,
      headers: {
        ...UNTRUSTED_FILE_HEADERS,
        "Content-Type": frameType,
        "Cache-Control": "private, no-store",
      },
    })
  } catch (error) {
    if (error instanceof XanoCreativeAssetError) {
      return NextResponse.json({ error: error.message }, { status: 502 })
    }
    return apiErrorResponse(request, error, { action: "Load the creative frame", saved: "read" })
  }
}
