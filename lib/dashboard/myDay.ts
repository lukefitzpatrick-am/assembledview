/**
 * Shapes GET /api/ava/my-priorities (get_my_priorities) for the dashboard's
 * "My day" row (R9). Browser safe; anything missing or unexpected reads as
 * unavailable rather than zero.
 */
type MyDayTask = { id: number; title: string; due: string; overdue: boolean; href: string }
export type MyDayPart<T> = { ok: true; value: T } | { ok: false; note: string }
export type MyDay = {
  tasks: MyDayPart<{ rows: MyDayTask[]; total: number }>
  dataQuality: MyDayPart<{ open: number }>
  monthEnd: MyDayPart<{ monthLabel: string; ready: number; held: number }>
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null)
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)

function part<T>(raw: unknown, read: (o: Obj) => T | null): MyDayPart<T> {
  const o = obj(raw)
  if (!o) return { ok: false, note: "Not available." }
  if (typeof o.unavailable === "string") return { ok: false, note: o.unavailable }
  const value = read(o)
  return value === null ? { ok: false, note: "Not available." } : { ok: true, value }
}

export function shapeMyDay(body: unknown): MyDay {
  const b = obj(body) ?? {}
  return {
    tasks: part(b.tasks, (o) => {
      const total = num(o.dueWithin7Days)
      if (total === null || !Array.isArray(o.tasks)) return null
      const rows = o.tasks.flatMap((t): MyDayTask[] => {
        const r = obj(t)
        const id = num(r?.id)
        if (!r || id === null) return []
        // A title only when Codex marked it safe; otherwise the task number.
        const title = typeof r.title === "string" && r.title.trim() ? r.title : `Task ${id}`
        return [{ id, title, due: typeof r.due === "string" ? r.due : "", overdue: r.overdue === true, href: `/tasks/${id}` }]
      })
      return { rows, total }
    }),
    dataQuality: part(b.dataQuality, (o) => {
      const open = num(o.open)
      return open === null ? null : { open }
    }),
    monthEnd: part(b.monthEndThisMonthAllClients, (o) => {
      const ready = num(obj(o.ready)?.invoices)
      if (ready === null || !Array.isArray(o.held)) return null
      return { monthLabel: typeof o.monthLabel === "string" ? o.monthLabel : "This month", ready, held: o.held.length + (num(o.moreHeld) ?? 0) }
    }),
  }
}
