import { NextResponse } from "next/server"

import { isBlobInFolder } from "@/lib/creative/blobOwnership"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { parsePlanFileJson } from "@/lib/docs/planVersionFiles"
import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"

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
 * The Blob target of a stored plan document, only in the plan's own
 * `plans/<mba>/` folder on the app's store (L8). Null when not stored there.
 */
export function storedPlanFileTarget(
  file: unknown,
  mbaNumber: string,
): { target: string; filename: string; mime: string } | null {
  const parsed = parsePlanFileJson(file, "attachment")
  if (!parsed) return null

  const mba = String(mbaNumber ?? "").trim()
  if (!mba || mba.includes("/")) return null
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
  if (!blobTarget) return null
  return { target: blobTarget, filename: parsed.filename, mime: mimeFromFile(file, parsed.filename) }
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

  const stored = storedPlanFileTarget(file, mbaNumber)
  if (!stored) return notSaved()

  const filename = stored.filename
  const headers: Record<string, string> = {
    "Content-Type": stored.mime,
    ...FILE_RESPONSE_HEADERS,
    "Content-Disposition": contentDisposition("attachment", filename),
    "X-Content-Type-Options": "nosniff",
  }

  const blobResult = await getPrivateBlob(stored.target)
  if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) return notSaved()
  const size = blobResult.blob.size
  if (typeof size === "number" && Number.isFinite(size) && size >= 0) {
    headers["Content-Length"] = String(size)
  }
  return new NextResponse(blobResult.stream, { status: 200, headers })
}
