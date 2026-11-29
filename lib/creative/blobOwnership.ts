/**
 * A creative row may only name a file inside its own campaign's folder,
 * `creative/<mba>/`, the prefix the upload route issues tokens for. Every
 * route that reads, serves or deletes a row's blob checks this first, because
 * the private Blob store also holds other clients' files and staff-only files.
 *
 * The check mirrors what `@vercel/blob` will actually fetch: a full URL must be
 * https on a `*.blob.vercel-storage.com` host; anything else is a pathname the
 * SDK resolves against the store. The URL parser resolves `.` / `..` (and their
 * `%2e` forms), so the resolved, decoded path is what is compared.
 */

const BLOB_HOST_SUFFIX = ".blob.vercel-storage.com"
const RESOLVE_BASE = "https://store.private.blob.vercel-storage.com/"

/** Upload tokens and registrations use this prefix. */
export function creativePathPrefix(mbaNumber: string): string {
  return `creative/${mbaNumber}/`
}

function isUrlLike(value: string): boolean {
  // Same test as @vercel/blob's isUrl: anything else is treated as a pathname.
  return value.startsWith("http://") || value.startsWith("https://")
}

/** The decoded path the SDK would request, or null when it would leave the store. */
function resolvedBlobPath(urlOrPathname: string): string | null {
  if (!urlOrPathname || urlOrPathname.includes("\\")) return null
  let url: URL
  try {
    if (isUrlLike(urlOrPathname)) {
      url = new URL(urlOrPathname)
      if (
        url.protocol !== "https:" ||
        !url.hostname.endsWith(BLOB_HOST_SUFFIX) ||
        url.username ||
        url.password ||
        url.port
      ) {
        return null
      }
    } else {
      url = new URL(urlOrPathname, RESOLVE_BASE)
      if (url.origin !== new URL(RESOLVE_BASE).origin) return null
    }
    return decodeURIComponent(url.pathname)
  } catch {
    return null
  }
}

function hasDotSegment(path: string): boolean {
  return path.split("/").some((segment) => segment === "." || segment === "..")
}

/**
 * True when both the stored pathname and the URL the server will fetch point
 * at the same file inside `creative/<mba>/`.
 */
export function isCreativeBlobForMba(
  row: { blob_url: string; blob_pathname: string },
  mbaNumber: string,
): boolean {
  const mba = typeof mbaNumber === "string" ? mbaNumber.trim() : ""
  if (!mba || mba.includes("/") || mba.includes("\\") || mba === "." || mba === "..") return false

  const pathname = typeof row.blob_pathname === "string" ? row.blob_pathname : ""
  const blobUrl = typeof row.blob_url === "string" ? row.blob_url : ""
  const prefix = creativePathPrefix(mba)
  if (!pathname.startsWith(prefix) || pathname.length === prefix.length) return false
  if (pathname.includes("\\") || hasDotSegment(pathname)) return false

  const fromPathname = resolvedBlobPath(pathname)
  const fromUrl = resolvedBlobPath(blobUrl)
  if (!fromPathname || !fromUrl) return false
  if (fromPathname !== `/${pathname}` || fromUrl !== fromPathname) return false
  return !hasDotSegment(fromUrl)
}

const INLINE_SAFE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
])

/** The normalised type when it is safe to render inline, else null. */
export function inlineSafeCreativeMime(mime: string | null | undefined): string | null {
  const base = String(mime ?? "").split(";")[0].trim().toLowerCase()
  return INLINE_SAFE_MIMES.has(base) ? base : null
}

/** Raster images and plain video only. SVG, HTML, PDF and archives never render inline. */
export function isInlineSafeCreativeMime(mime: string | null | undefined): boolean {
  return inlineSafeCreativeMime(mime) !== null
}

/**
 * Headers for a user-supplied file served from the app's origin: nothing in it
 * may run as a page, whatever its declared type.
 */
export const UNTRUSTED_FILE_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox",
}
