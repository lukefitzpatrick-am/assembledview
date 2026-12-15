/**
 * Focus list on Tasks (Codex redesign, Q618 and Q622): the page's default
 * filters, and the four number tiles, each a filter. Pure.
 */
import { addDaysISO } from "@/lib/dates/civil"
import { MY_WEEK_STATUSES } from "@/lib/codex/quickAddParse"
import type { TasksFilterState } from "@/lib/codex/queryHelpers"

/** Open statuses: everything but Done. */
export const OPEN_STATUSES: readonly string[] = MY_WEEK_STATUSES

/** URL keys that set a list filter. Any of them on the URL skips the defaults. */
const FILTER_KEYS = [
  "mba", "client", "q", "assignee", "category", "status", "all", "mine", "week", "sort",
  "priority", "overdue", "unassigned", "no_client", "created_by", "due_from", "due_to", "source", "mywork",
] as const

export function hasTaskFilterParams(params: { has(name: string): boolean; get(name: string): string | null }): boolean {
  if (FILTER_KEYS.some((key) => params.has(key))) return true
  // A saved view id (not list or board) brings its own filters.
  const view = params.get("view")
  return view != null && view !== "list" && view !== "board"
}

/** The page opens on: assigned to me, open tasks (Q618). */
export function focusDefaults(): TasksFilterState {
  return {
    clientId: "",
    mbaNumber: "",
    search: "",
    assigneeEmail: "",
    category: "",
    statuses: [...OPEN_STATUSES],
    mine: true,
    myWeek: false,
    priorities: [],
    overdue: false,
    unassigned: false,
    noClient: false,
    createdByEmail: "",
    dueFrom: "",
    dueTo: "",
    sources: [],
    myWork: "assigned",
  }
}

export type FocusTile = "overdue" | "week" | "waiting" | "assigned_by"

export const FOCUS_TILES: ReadonlyArray<{ key: FocusTile; label: string; hint: string }> = [
  { key: "overdue", label: "Overdue", hint: "My open tasks past their due date" },
  { key: "week", label: "Due this week", hint: "My open tasks due today or in the next 7 days" },
  { key: "waiting", label: "Waiting on others", hint: "My tasks set to Waiting, held up by someone else" },
  { key: "assigned_by", label: "I assigned, still open", hint: "Tasks I gave to someone else that are not done" },
]

/** The filters a tile shows: a clean slate plus its own rule. */
export function tileFilters(tile: FocusTile, todayYmd: string): TasksFilterState {
  const base = focusDefaults()
  if (tile === "overdue") return { ...base, statuses: [], overdue: true }
  if (tile === "week") return { ...base, dueFrom: todayYmd, dueTo: addDaysISO(todayYmd, 7) }
  if (tile === "waiting") return { ...base, statuses: ["waiting"] }
  return { ...base, myWork: "assigned_by" }
}

function normalised(state: TasksFilterState): string {
  return JSON.stringify({
    ...focusDefaults(),
    ...state,
    statuses: [...state.statuses].sort(),
    priorities: [...(state.priorities ?? [])].sort(),
    sources: [...(state.sources ?? [])].sort(),
    myWork: state.myWork ?? null,
  })
}

/** The tile whose filters the list shows now, if any. */
export function activeTile(state: TasksFilterState, todayYmd: string): FocusTile | null {
  const now = normalised(state)
  return FOCUS_TILES.find((tile) => normalised(tileFilters(tile.key, todayYmd)) === now)?.key ?? null
}

/** True when the statuses are exactly the open set (one "Open tasks" chip). */
export function isOpenStatusSet(statuses: readonly string[]): boolean {
  return statuses.length === OPEN_STATUSES.length && OPEN_STATUSES.every((s) => statuses.includes(s))
}
