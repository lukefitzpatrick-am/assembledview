import { BlobNotFoundError } from "@vercel/blob"
import { NextResponse, type NextRequest } from "next/server"

import { getDb } from "@/db"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { isFeatureOn } from "@/lib/features/server"
import { readScreenCreativePreview } from "@/lib/screen/creative.server"
import { latestSnapshot, resolveScreenLink } from "@/lib/screen/store.server"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

function notFound() {
  return NextResponse.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } })
}

/**
 * The preview image for ad `n` (0 to 3) on the wall screen's creative slide.
 * No session: the signed device link is the authorisation, like the feed.
 * Serves only an ad named in the newest snapshot, by position, so the link
 * can't be used to read any other preview. 404 otherwise.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ link: string; n: string }> }) {
  const { link, n } = await params
  const index = Number(n)
  if (!Number.isInteger(index) || index < 0 || index > 3) return notFound()
  if (!(await isFeatureOn("wall_screen"))) return notFound()
  if (!(await resolveScreenLink(link))) return notFound()
  try {
    const item = (await latestSnapshot())?.creative?.items[index]
    if (!item) return notFound()
    const row = await readScreenCreativePreview(getDb(), item.platform, item.creativeKey)
    if (!row) {
      console.warn("[screen-creative] no cached preview", index)
      return notFound()
    }
    const blob = await getPrivateBlob(row.blobPathname)
    if (!blob || blob.statusCode !== 200 || !blob.stream) {
      console.warn("[screen-creative] preview blob unreadable", index, blob?.statusCode ?? "none")
      return notFound()
    }
    return new NextResponse(blob.stream, {
      status: 200,
      headers: {
        "Content-Type": blob.blob.contentType || row.mimeType || "application/octet-stream",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (err) {
    if (err instanceof BlobNotFoundError) {
      console.warn("[screen-creative] preview blob missing", index)
      return notFound()
    }
    console.error("[screen-creative]", err)
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } })
  }
}
