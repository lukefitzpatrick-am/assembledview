/**
 * Plain words for a failure (Q858-869): what went wrong, the field by its
 * on-screen label, what to do next, and whether anything was saved. Pure, so
 * routes, pages and tests share it. `apiErrorResponse` (server) sends it with
 * a reference; `readApiError` (pages) reads it back.
 *
 * Never put a database message, SQL, a saved value or a stack on screen: the
 * words here are written for people, and the cause goes to the server log
 * under the same reference.
 */
import { isDatabaseError, isLockConflict, isMissingColumn, isMissingRelation, sqlStateOf } from "@/lib/db/pgError"

/** Whether the failed request saved anything: "nothing" for one statement or one transaction. */
type SavedState = "nothing" | "unknown" | "read"

export type ErrorContext = {
  /** Column (or form field) name to its on-screen label. */
  labels?: Readonly<Record<string, string>>
  /** A column whose form field has another name (`mp_client_name` to `clientname_input`). */
  fieldNames?: Readonly<Record<string, string>>
  /** Default "nothing" for a write. Use "unknown" when the route ran more than one write outside a transaction. */
  saved?: SavedState
  /**
   * The route's own code throws errors written for people (Codex): an Error
   * that did not come from the database or an outside service keeps its text.
   */
  appErrorText?: boolean
}

export type DescribedError = {
  status: number
  /** Short stable code for the page and the Errors list. */
  code: string
  /** Plain words, ending with what was saved. */
  message: string
  /** The form field the problem is on, when known. */
  field?: string
  fieldErrors?: Record<string, string>
  sqlstate?: string
}

type ErrorLike = {
  name?: unknown
  message?: unknown
  code?: unknown
  cause?: unknown
  query?: unknown
  where?: unknown
  column_name?: unknown
  column?: unknown
  constraint_name?: unknown
  constraint?: unknown
  detail?: unknown
  status?: unknown
}

function chain(error: unknown): ErrorLike[] {
  const out: ErrorLike[] = []
  let current: unknown = error
  for (let i = 0; i < 5 && current != null && typeof current === "object"; i++) {
    out.push(current as ErrorLike)
    current = (current as ErrorLike).cause
  }
  return out
}

const str = (value: unknown): string => (typeof value === "string" ? value : "")

function first(errors: ErrorLike[], key: keyof ErrorLike): string {
  for (const e of errors) {
    const value = str(e[key])
    if (value) return value
  }
  return ""
}

function savedLine(saved: SavedState): string {
  if (saved === "read") return ""
  if (saved === "unknown") return " Some of your changes may have saved. Refresh the page to check before you try again."
  return " Nothing was saved."
}

/**
 * The column a failed parameter was bound to. Postgres names the parameter
 * (`where: unnamed portal parameter $12 = '...'`) and Drizzle keeps the query:
 * `"keyphone" = $12` (update) or the column list of a one-row insert.
 */
export function columnOfParameter(query: string, where: string): string | null {
  const n = /parameter \$(\d+)/.exec(where)?.[1]
  if (!n) return null
  const set = new RegExp(`"([^"]+)"\\s*=\\s*\\$${n}(?!\\d)`).exec(query)
  if (set) return set[1]
  const insert = /insert into\s+"[^"]+"\s*\(([^)]*)\)\s*values\s*\(([^)]*)\)/i.exec(query)
  if (!insert) return null
  const columns = insert[1].split(",").map((c) => c.trim().replace(/^"|"$/g, ""))
  const values = insert[2].split(",").map((v) => v.trim())
  const index = values.indexOf(`$${n}`)
  return index >= 0 ? (columns[index] ?? null) : null
}

/** `Key (mbaidentifier)=(...)` or `Key (a, b)=(...)`: the first column. */
function columnOfDetail(detail: string): string | null {
  const m = /Key \(([^)]+)\)=/.exec(detail)
  return m ? m[1].split(",")[0].trim().replace(/^"|"$/g, "") : null
}

/** What a value should look like, from the type Postgres expected. */
function formatHint(message: string): string {
  const type = /for type ([a-z ]+?)(?:\s*:|$)/i.exec(message)?.[1]?.trim().toLowerCase() ?? ""
  if (/^(bigint|integer|smallint)$/.test(type)) return "Use digits only, with no spaces, letters or symbols."
  if (/^(numeric|double precision|real)$/.test(type)) return "Use a number only, like 1500 or 12.5, with no $ or % sign."
  if (/date|timestamp/.test(type)) return "Pick the date from the calendar."
  if (type === "boolean") return "Use the tick box."
  return "Check what you typed and try again."
}

function labelled(column: string | null, ctx: ErrorContext): { field?: string; label: string } {
  if (!column) return { label: "" }
  const field = ctx.fieldNames?.[column] ?? column
  const label = ctx.labels?.[field] ?? ctx.labels?.[column]
  // An unlabelled column is not shown: its raw name means nothing to people.
  return label ? { field, label } : { label: "" }
}

function withField(base: Omit<DescribedError, "fieldErrors">, field: string | undefined, fieldMessage: string): DescribedError {
  return field ? { ...base, field, fieldErrors: { [field]: fieldMessage } } : base
}

function describeDatabase(errors: ErrorLike[], state: string, ctx: ErrorContext, saved: string): DescribedError | null {
  const pgMessage = str(errors.find((e) => e.code === state)?.message)
  if (state === "22P02" || state === "22003" || state === "22007" || state === "22008") {
    const column = columnOfParameter(first(errors, "query"), first(errors, "where")) ?? (first(errors, "column_name") || null)
    const { field, label } = labelled(column, ctx)
    const what =
      state === "22003"
        ? "is too large to store."
        : state === "22P02"
          ? "isn't in a form the app can store."
          : "isn't a real date."
    const hint = state === "22003" ? "Use a smaller number." : formatHint(pgMessage)
    const fieldMessage = `This ${what.replace(/\.$/, "")}. ${hint}`
    const message = label ? `${label} ${what} ${hint}${saved}` : `One of the values ${what} ${hint}${saved}`
    return withField({ status: 400, code: "invalid_value", message, sqlstate: state }, field, fieldMessage)
  }
  if (state === "22001") {
    const limit = /\((\d+)\)/.exec(pgMessage)?.[1]
    const keep = limit ? ` Keep it to ${limit} characters or fewer.` : " Shorten it and try again."
    const { field, label } = labelled(first(errors, "column_name") || null, ctx)
    const message = `${label || "One of the text fields"} is too long.${keep}${saved}`
    return withField({ status: 400, code: "too_long", message, sqlstate: state }, field, `Too long.${keep}`)
  }
  if (state === "23502") {
    const { field, label } = labelled(first(errors, "column_name") || first(errors, "column") || null, ctx)
    const message = `${label || "A required field"} is empty. Fill it in and save again.${saved}`
    return withField({ status: 400, code: "required", message, sqlstate: state }, field, "This is required.")
  }
  if (state === "23505") {
    const { field, label } = labelled(columnOfDetail(first(errors, "detail")), ctx)
    const message = `${label || "One of the values"} is already used by another record. Choose a different one.${saved}`
    return withField(
      { status: 409, code: "already_used", message, sqlstate: state },
      field,
      "Already used by another record. Choose a different one.",
    )
  }
  if (state === "23503") {
    const stillUsed = /still referenced/i.test(first(errors, "detail"))
    const message = stillUsed
      ? `Other records still use this, so it can't be removed. Remove or move those first.${saved}`
      : `This points to a record that no longer exists. Refresh the page and try again.${saved}`
    return { status: 409, code: stillUsed ? "still_used" : "linked_record_missing", message, sqlstate: state }
  }
  if (state === "23514") {
    const constraint = first(errors, "constraint_name") || first(errors, "constraint")
    const column = Object.keys(ctx.labels ?? {}).find((name) => constraint.includes(name)) ?? null
    const { field, label } = labelled(column, ctx)
    const message = label
      ? `${label} has a value the app doesn't allow. Check it and save again.${saved}`
      : `One of the values isn't allowed. Check the form and save again.${saved}`
    return withField({ status: 400, code: "not_allowed", message, sqlstate: state }, field, "This value isn't allowed.")
  }
  if (state === "57014") {
    return {
      status: 503,
      code: "too_slow",
      message: `The database took too long to answer. Try again in a minute.${saved}`,
      sqlstate: state,
    }
  }
  return null
}

/** An Error the app threw with words for people; a TypeError and the like is a code fault, never shown. */
function isAppError(error: unknown): error is Error {
  return error instanceof Error && !(error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError || error instanceof SyntaxError)
}

/** The status of an Anthropic SDK error (it carries `status` and the API's `requestID`). */
function anthropicStatus(errors: ErrorLike[]): number | null {
  for (const e of errors) {
    const requestId = (e as { requestID?: unknown }).requestID
    if (typeof e.status === "number" && (typeof requestId === "string" || /"type":"error"/.test(str(e.message)))) return e.status
    if (/overloaded_error|Overloaded/.test(str(e.message))) return 529
  }
  return null
}

/**
 * The plain words for `error`. Errors the app raised on purpose with words
 * for people are answered by the route before this; anything here is
 * unexpected, so its own message is never shown.
 */
export function describeError(error: unknown, ctx: ErrorContext = {}): DescribedError {
  const errors = chain(error)
  const savedState = ctx.saved ?? "nothing"
  const saved = savedLine(savedState)
  const state = sqlStateOf(error)

  if (state) {
    const described = describeDatabase(errors, state, ctx, saved)
    if (described) return described
  }
  if (isLockConflict(error)) {
    return {
      status: 409,
      code: "try_again",
      message: `Someone else was changing this at the same moment. Try again.${saved}`,
      sqlstate: state ?? undefined,
    }
  }
  if (isMissingColumn(error) || isMissingRelation(error)) {
    return {
      status: 503,
      code: "database_update_needed",
      message: `This part of the app is waiting on a database update that hasn't been run yet. Tell an admin.${saved}`,
      sqlstate: state ?? undefined,
    }
  }

  const messages = errors.map((e) => str(e.message)).join(" ")
  if (/\[snowflake\]|circuit breaker/i.test(messages)) {
    return {
      status: 503,
      code: "delivery_data_slow",
      message: `Delivery data is slow or unavailable right now. Try again in a minute.${saved}`,
    }
  }
  if (/\bGraph\b.*\b40[13]\b/.test(messages)) {
    return {
      status: 502,
      code: "microsoft_refused",
      message: `Microsoft 365 refused this because the app doesn't have permission. Tell an admin.${saved}`,
    }
  }
  // A missing or empty Anthropic key fails before any request, so it has no status.
  const anthropic = /ANTHROPIC_API_KEY|Could not resolve authentication method/.test(messages) ? 401 : anthropicStatus(errors)
  if (anthropic) {
    const busy = anthropic === 429 || anthropic >= 500
    return busy
      ? {
          status: 503,
          code: "ava_busy",
          message: `AVA is busy right now. Try again in a minute, or fill it in by hand.${saved}`,
        }
      : {
          status: 502,
          code: "ava_setup",
          message: `AVA couldn't do this because of a set-up problem on our side. Admins can see it on the Errors page. Fill it in by hand for now.${saved}`,
        }
  }
  if (/CONNECT_TIMEOUT|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch failed/i.test(messages + errors.map((e) => str(e.code)).join(" "))) {
    return {
      status: 503,
      code: "unreachable",
      message: `The app couldn't reach a service it needs just now. Try again in a minute.${saved}`,
    }
  }
  if (ctx.appErrorText && isAppError(error) && error.message.trim() && sqlStateOf(error) == null && !isDatabaseError(error)) {
    const text = error.message.trim()
    return { status: 500, code: "app_error", message: `${/[.!?]$/.test(text) ? text : `${text}.`}${saved}` }
  }
  return {
    status: 500,
    code: "unexpected",
    message: `Something unexpected stopped this.${saved} Try again. If it happens again, send the reference to an admin.`,
    sqlstate: state ?? undefined,
  }
}

/** A short reference people can read out: no 0/O or 1/I. */
export function newErrorRef(random: () => number = Math.random): string {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
  let out = ""
  for (let i = 0; i < 6; i++) out += alphabet[Math.floor(random() * alphabet.length)]
  return out
}

/**
 * The cause for the server log, without the values people typed: quoted
 * values and anything after "params:" are removed (Q863).
 */
export function loggableCause(error: unknown): string {
  return chain(error)
    .map((e) => {
      const name = str(e.name) || "Error"
      const code = str(e.code)
      const message = str(e.message)
        .split(/\nparams:/)[0]
        .replace(/^Failed query:[\s\S]*$/, "Failed query")
        .replace(/"[^"]*"|'[^']*'/g, "…")
        .slice(0, 300)
      return `${name}${code ? ` ${code}` : ""}: ${message}`
    })
    .join(" <- ")
}
