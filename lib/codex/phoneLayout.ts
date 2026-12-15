/**
 * Codex phase 5 phone layout (switch `codex_phone_layout`, P5-D4: the
 * phone browser only, no app). Pure rules shared by the Tasks list and the
 * task panel; the breakpoint is `hooks/use-mobile.tsx` (under 768 px).
 */

/** Task list columns kept on a phone: what the task is, its state, when it is due, and its menu. */
const PHONE_TASK_COLUMNS = ["title", "status", "due_date", "actions"] as const

/** Task list columns shown by default on a wider screen (Q620); the rest come back from Columns. */
const DEFAULT_TASK_COLUMNS = ["select", "title", "client", "status", "assignee", "due_date", "actions"] as const

/** Columns a person can add back from the Columns menu, with their labels. */
export const OPTIONAL_TASK_COLUMNS = [
  { id: "category", label: "Category" },
  { id: "priority", label: "Priority" },
  { id: "estimate", label: "Estimate" },
  { id: "updated_at", label: "Updated" },
] as const

/**
 * Column visibility for the task list: on a phone the phone set; on a wider
 * screen the default set plus the optional columns the person turned on.
 */
export function taskColumnVisibility(
  phone: boolean,
  columnIds: readonly string[],
  extra: readonly string[] = [],
): Record<string, boolean> {
  const keep = new Set<string>(phone ? PHONE_TASK_COLUMNS : [...DEFAULT_TASK_COLUMNS, ...extra])
  return Object.fromEntries(columnIds.map((id) => [id, keep.has(id)]))
}

/** The task panel fills a phone's screen; elsewhere it keeps the person's chosen width, at most 80% of the window. */
export function taskPanelStyle(phone: boolean, width: number): { width: string; maxWidth: string } {
  return phone ? { width: "100vw", maxWidth: "100vw" } : { width: `${width}px`, maxWidth: "80vw" }
}
