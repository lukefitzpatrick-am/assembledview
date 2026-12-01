/**
 * Confirm before writes (security L10): a preview and its apply never run in
 * the same agent run, so the person's yes always comes in a later message.
 * The context lives for one request, which is one run.
 */
import type { AvaToolContext } from "./types"

/** "ingest": the staged schedule review. "lines": an adjust_line_items diff. */
export type AvaPreviewKind = "ingest" | "lines"

export function markPreviewed(context: AvaToolContext, kind: AvaPreviewKind): void {
  ;(context.previewsThisRun ??= new Set()).add(kind)
}

/** The refusal when this run already showed the preview, else null. */
export function sameRunApplyRefusal(context: AvaToolContext, kind: AvaPreviewKind): string | null {
  return context.previewsThisRun?.has(kind)
    ? "Refused: you showed the preview in this same reply. Show it to the person, stop, and apply only after they say yes in their next message."
    : null
}
