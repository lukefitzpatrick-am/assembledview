/**
 * Board by client (Codex redesign, Q615 option 3): the Tasks board split into
 * one lane per client, each with the status columns. Pure.
 */
import { isOverdueYmd } from "@/lib/codex/dueDate"
import { TASK_STATUSES, type CodexTask, type TaskStatus } from "@/lib/codex/types"

export type ClientLane = {
  key: string
  label: string
  columns: Record<TaskStatus, CodexTask[]>
  open: number
  overdue: number
}

function emptyColumns(): Record<TaskStatus, CodexTask[]> {
  return Object.fromEntries(TASK_STATUSES.map((s) => [s, [] as CodexTask[]])) as Record<TaskStatus, CodexTask[]>
}

/**
 * Lanes from the loaded board columns: most overdue first, then by name, with
 * tasks that have no client last. A status outside the five sits with To do.
 */
export function clientLanes(
  columns: Record<TaskStatus, CodexTask[]>,
  clientName: (id: number) => string | undefined,
): ClientLane[] {
  const byKey = new Map<string, ClientLane>()
  for (const status of TASK_STATUSES) {
    for (const task of columns[status] ?? []) {
      const id = task.client_id == null ? null : Number(task.client_id)
      const key = id == null || !Number.isFinite(id) ? "none" : String(id)
      let lane = byKey.get(key)
      if (!lane) {
        lane = { key, label: key === "none" ? "No client" : clientName(Number(key)) ?? `Client ${key}`, columns: emptyColumns(), open: 0, overdue: 0 }
        byKey.set(key, lane)
      }
      lane.columns[status].push(task)
      if (status !== "done") lane.open += 1
      if (isOverdueYmd(task.due_date ?? null, task.status)) lane.overdue += 1
    }
  }
  return [...byKey.values()].sort((a, b) => {
    if ((a.key === "none") !== (b.key === "none")) return a.key === "none" ? 1 : -1
    return b.overdue - a.overdue || a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
  })
}
