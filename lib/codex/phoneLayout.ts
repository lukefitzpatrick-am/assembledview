/**
 * Codex phase 5 phone layout (switch `codex_phone_layout`, P5-D4: the
 * phone browser only, no app). Pure rules shared by the Tasks list and the
 * task panel; the breakpoint is `hooks/use-mobile.tsx` (under 768 px).
 */

/** Task list columns kept on a phone: what the task is, its state, when it is due, and its menu. */
export const PHONE_TASK_COLUMNS = ["title", "status", "due_date", "actions"] as const

/** Column visibility for the task list: every column on a wider screen, the phone set on a phone. */
export function taskColumnVisibility(phone: boolean, columnIds: readonly string[]): Record<string, boolean> {
  if (!phone) return {}
  const keep = new Set<string>(PHONE_TASK_COLUMNS)
  return Object.fromEntries(columnIds.map((id) => [id, keep.has(id)]))
}

/** The task panel fills a phone's screen; elsewhere it keeps the person's chosen width, at most 80% of the window. */
export function taskPanelStyle(phone: boolean, width: number): { width: string; maxWidth: string } {
  return phone ? { width: "100vw", maxWidth: "100vw" } : { width: `${width}px`, maxWidth: "80vw" }
}
