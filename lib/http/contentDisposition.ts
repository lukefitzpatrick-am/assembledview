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
