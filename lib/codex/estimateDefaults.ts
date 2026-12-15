import type { TaskCategory } from "@/lib/codex/types"

/**
 * Q673: a task with no estimate counts at a default for its type, shown in
 * grey as "est." until someone sets one. Estimates stay optional (Q674).
 */
export const DEFAULT_ESTIMATE_MINUTES: Readonly<Record<TaskCategory, number>> = {
  reporting: 120,
  pacing: 60,
  creative: 180,
  finance: 60,
  admin: 30,
  meeting_followup: 30,
  other: 60,
}

/** A task with no type. */
export const UNTYPED_ESTIMATE_MINUTES = 60

export function defaultEstimateMinutes(category: string | null | undefined): number {
  return (DEFAULT_ESTIMATE_MINUTES as Record<string, number>)[category ?? ""] ?? UNTYPED_ESTIMATE_MINUTES
}

/** The minutes a task counts for, and whether that is the default. */
export function effectiveEstimate(task: {
  estimated_minutes?: number | null
  category?: string | null
}): { minutes: number; isDefault: boolean } {
  const set = task.estimated_minutes
  if (set != null && Number.isFinite(set) && set > 0) return { minutes: set, isDefault: false }
  return { minutes: defaultEstimateMinutes(task.category), isDefault: true }
}

/** Q675: hours a week for tasks from a request body; undefined when absent or out of 0 to 80. */
export function parseTaskHoursPerWeek(raw: unknown): number | undefined {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN
  return Number.isFinite(n) && n >= 0 && n <= 80 ? Math.round(n * 10) / 10 : undefined
}

export function sumEstimates(tasks: ReadonlyArray<{ estimated_minutes?: number | null; category?: string | null }>): number {
  return tasks.reduce((total, task) => total + effectiveEstimate(task).minutes, 0)
}
