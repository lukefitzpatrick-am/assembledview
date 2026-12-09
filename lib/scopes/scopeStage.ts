/**
 * Scope of work stages (pack 2). The stage is stored in `project_status`.
 * Old values keep working: Submitted reads as With client, Approved as Signed,
 * In-Progress as Live. No stored status is rewritten.
 *
 * Billing: Signed and Live bill. A closed scope (Completed or Cancelled) keeps
 * the months up to and including its close month. An old closed scope with no
 * close month: Completed keeps every month, Cancelled stays out of booked.
 */

export const SCOPE_STAGES = ["Draft", "With client", "Signed", "Live", "Completed", "Cancelled"] as const

export type ScopeStage = (typeof SCOPE_STAGES)[number]

/** Stages a new scope can be saved in. The rest are set from the scope page. */
export const SCOPE_CREATE_STAGES: readonly ScopeStage[] = ["Draft", "With client"]

const key = (raw: string) => raw.trim().toLowerCase().replace(/[\s_-]+/g, "-")

const BY_KEY = new Map<string, ScopeStage>([
  ...SCOPE_STAGES.map((s) => [key(s), s] as const),
  ["submitted", "With client"],
  ["approved", "Signed"],
  ["in-progress", "Live"],
])

export function resolveScopeStage(raw: string | null | undefined): ScopeStage | null {
  return raw ? (BY_KEY.get(key(String(raw))) ?? null) : null
}

export const isClosedStage = (stage: ScopeStage | null): boolean =>
  stage === "Completed" || stage === "Cancelled"

/** "YYYY-MM" from a stored close date ("2026-02-01") or a month key. */
function closeMonthKey(closedOn: unknown): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(String(closedOn ?? ""))
  return m ? `${m[1]}-${m[2]}` : null
}

export type ScopeBillingFields = {
  project_status?: string | null
  closed_on?: string | null
  /** Pack 3: a complimentary scope never bills, whatever its schedule says. */
  bill_shape?: string | null
}

/**
 * How a scope's scheduled month shows in finance: booked, draft (not yet
 * signed, shown only when drafts are asked for) or none (after the close month).
 */
export function scopeMonthBilling(
  scope: ScopeBillingFields,
  year: number,
  month: number,
): "booked" | "draft" | "none" {
  if (scope.bill_shape === "complimentary") return "none"
  const stage = resolveScopeStage(scope.project_status)
  if (stage === "Signed" || stage === "Live") return "booked"
  if (isClosedStage(stage)) {
    const close = closeMonthKey(scope.closed_on)
    if (close) return `${year}-${String(month).padStart(2, "0")}` <= close ? "booked" : "none"
    return stage === "Completed" ? "booked" : "draft"
  }
  return "draft"
}

/** Signed or Live: counts as a live scope on the dashboards. */
export function isLiveScopeStage(raw: string | null | undefined): boolean {
  const stage = resolveScopeStage(raw)
  return stage === "Signed" || stage === "Live"
}

/** Where a scope can go next. Unknown or blank stages act as Draft. */
export const SCOPE_STAGE_MOVES: Record<ScopeStage, readonly ScopeStage[]> = {
  Draft: ["With client", "Signed", "Cancelled"],
  "With client": ["Signed", "Cancelled"],
  Signed: ["Live", "Completed", "Cancelled"],
  Live: ["Completed", "Cancelled"],
  Completed: [],
  Cancelled: [],
}

export type ScopeStageInput = {
  to?: unknown
  signed_by_name?: unknown
  signed_on?: unknown
  signed_file_url?: unknown
  closed_month?: unknown
  closed_reason?: unknown
}

export type ScopeStagePatch = {
  project_status: ScopeStage
  signed_by_name?: string
  signed_on?: string
  signed_file_url?: string
  signed_marked_by?: string | null
  closed_on?: string
  closed_reason?: string | null
}

/** Draft and With client never billed. */
export const wasSigned = (stage: ScopeStage): boolean => stage !== "Draft" && stage !== "With client"

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")

/**
 * Check a stage move and build the columns to write. Signed needs who signed,
 * the date and a link to the signed file (Q208: any admin, their email kept).
 * Closing needs the close month; Cancelled also needs a reason.
 */
export function planScopeStageMove(
  currentRaw: string | null | undefined,
  input: ScopeStageInput,
  actorEmail: string | null,
): { ok: true; patch: ScopeStagePatch } | { ok: false; error: string } {
  const current = resolveScopeStage(currentRaw) ?? "Draft"
  const to = resolveScopeStage(text(input.to))
  if (!to) return { ok: false, error: "Pick a stage" }
  if (!SCOPE_STAGE_MOVES[current].includes(to)) {
    return { ok: false, error: `A scope that is ${current} can't move to ${to}` }
  }

  if (to === "Signed") {
    const name = text(input.signed_by_name)
    const on = text(input.signed_on)
    const url = text(input.signed_file_url)
    if (!name) return { ok: false, error: "Add who signed for the client" }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || new Date(`${on}T00:00:00Z`).toISOString().slice(0, 10) !== on) {
      return { ok: false, error: "Add the date it was signed" }
    }
    if (!/^https:\/\/\S+$/i.test(url)) {
      return { ok: false, error: "Add a link to the signed file (starting https://)" }
    }
    return {
      ok: true,
      patch: {
        project_status: to,
        signed_by_name: name.slice(0, 200),
        signed_on: on,
        signed_file_url: url.slice(0, 2000),
        signed_marked_by: actorEmail,
      },
    }
  }

  // Cancelled before signing: nothing was ever booked, so no close month.
  if (to === "Cancelled" && !wasSigned(current)) {
    const reason = text(input.closed_reason)
    if (!reason) return { ok: false, error: "Add why it was cancelled" }
    return { ok: true, patch: { project_status: to, closed_reason: reason.slice(0, 2000) } }
  }

  if (isClosedStage(to)) {
    const month = text(input.closed_month)
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return { ok: false, error: "Pick the last month that bills" }
    }
    const reason = text(input.closed_reason)
    if (to === "Cancelled" && !reason) return { ok: false, error: "Add why it was cancelled" }
    return {
      ok: true,
      patch: { project_status: to, closed_on: `${month}-01`, closed_reason: reason.slice(0, 2000) || null },
    }
  }

  return { ok: true, patch: { project_status: to } }
}
