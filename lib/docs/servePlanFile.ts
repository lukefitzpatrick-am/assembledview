import { NextResponse } from "next/server"

import { isBlobInFolder } from "@/lib/creative/blobOwnership"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { parsePlanFileJson } from "@/lib/docs/planVersionFiles"

function escapeDispositionFilename(name: string): string {
  return name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}

function asRecord(file: unknown): Record<string, unknown> | null {
  if (!file || typeof file !== "object" || Array.isArray(file)) return null
  return file as Record<string, unknown>
}

function pathOfUrl(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname).replace(/^\//, "")
  } catch {
    return ""
  }
}

function mimeFromFile(file: unknown, filename: string): string {
  const obj = asRecord(file)
  if (typeof obj?.mime === "string" && obj.mime.trim()) return obj.mime.trim()
  const lower = filename.toLowerCase()
  if (lower.endsWith(".pdf")) return "application/pdf"
  if (lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  }
  return "application/octet-stream"
}

/**
 * Stream a stored plan document as an attachment. Never generates. Never
 * redirects the browser at the blob URL. Only a file in the plan's own
 * `plans/<mba>/` folder on the app's Blob store is read (L8); nothing is
 * fetched from any other host.
 */
export async function servePlanFileAttachment(file: unknown, mbaNumber: string): Promise<NextResponse> {
  const notSaved = () =>
    NextResponse.json({ error: "No stored document for this version", code: "NOT_SAVED" }, { status: 404 })

  const parsed = parsePlanFileJson(file, "attachment")
  if (!parsed) return notSaved()

  const mba = String(mbaNumber ?? "").trim()
  if (!mba || mba.includes("/")) return notSaved()
  const prefix = `plans/${mba}/`

  const obj = asRecord(file)
  const pathname =
    typeof obj?.pathname === "string" && obj.pathname.trim() && !obj.pathname.trim().startsWith("http")
      ? obj.pathname.trim()
      : null
  const blobTarget = pathname
    ? isBlobInFolder({ blob_pathname: pathname, blob_url: pathname }, prefix)
      ? pathname
      : null
    : isBlobInFolder({ blob_pathname: pathOfUrl(parsed.url), blob_url: parsed.url }, prefix)
      ? parsed.url
      : null
  if (!blobTarget) return notSaved()

  const filename = escapeDispositionFilename(parsed.filename)
  const headers: Record<string, string> = {
    "Content-Type": mimeFromFile(file, parsed.filename),
    "Content-Disposition": `attachment; filename="${filename}"`,
    "X-Content-Type-Options": "nosniff",
  }

  const blobResult = await getPrivateBlob(blobTarget)
  if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) return notSaved()
  const size = blobResult.blob.size
  if (typeof size === "number" && Number.isFinite(size) && size >= 0) {
    headers["Content-Length"] = String(size)
  }
  return new NextResponse(blobResult.stream, { status: 200, headers })
}
