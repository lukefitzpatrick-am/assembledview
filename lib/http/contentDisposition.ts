/**
 * Content-Disposition for a stored or user-supplied file name (RFC 6266).
 * The quoted `filename` is a printable-ASCII fallback; `filename*` carries the
 * full UTF-8 name. Never throws in `Headers`, never breaks out of the quotes.
 */
export function contentDisposition(type: "attachment" | "inline", name: string): string {
  const full =
    String(name ?? "")
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD")
      .trim() || "download"
  const ascii = full.replace(/[^\x20-\x7e]|["\\]/g, "_")
  const encoded = encodeURIComponent(full).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

/**
 * Sent with every file a route returns (security L2): opened directly, the file
 * runs no script and loads nothing, and the browser never guesses its type.
 * Applies whether or not the `security_headers` switch is on.
 */
export const FILE_RESPONSE_HEADERS = {
  "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
  "X-Content-Type-Options": "nosniff",
} as const
