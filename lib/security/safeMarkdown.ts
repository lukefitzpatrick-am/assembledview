/**
 * Markdown written by people or by Ava (client brain, chat replies) renders
 * with no images (a remote image leaks the viewer's visit) and only http(s)
 * and mailto links (no javascript:, data: or relative tricks).
 */
export function safeHref(url: string): string {
  const trimmed = url.trim()
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed
  return ""
}

/** Props for react-markdown on stored, user-written text. */
export const UNTRUSTED_MARKDOWN_PROPS = {
  urlTransform: safeHref,
  disallowedElements: ["img"],
  unwrapDisallowed: true,
} as const
