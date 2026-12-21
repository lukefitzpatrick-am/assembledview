/**
 * The page side of `apiErrorResponse` (Q858-869): one reader for any refused
 * request. `message` is the server's plain words (or `fallback` when it sent
 * none), `ref` the reference, `fieldErrors` the messages to show under fields,
 * `detail` the admin-only copy text. `failureText` adds the reference; never
 * wrap it in another "Failed to ..." line.
 */
export type ApiFailure = {
  status: number
  message: string
  code?: string
  ref?: string
  fieldErrors: Record<string, string>
  detail?: string
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

/** Reads `{ error, message, code, ref, fieldErrors, detail }`; `fieldErrors` may be strings or Zod's string arrays. */
export function apiFailureFromBody(status: number, body: unknown, fallback: string): ApiFailure {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {}
  const fieldErrors: Record<string, string> = {}
  const raw = record.fieldErrors
  if (raw && typeof raw === "object") {
    for (const [field, value] of Object.entries(raw as Record<string, unknown>)) {
      const message = Array.isArray(value) ? text(value[0]) : text(value)
      if (message) fieldErrors[field] = message
    }
  }
  // A plain sentence in `error` wins; a bare code there ("approve_failed") falls back to `message`.
  const error = text(record.error)
  const isCode = /^[a-z0-9_]+$/.test(error)
  const message = (!isCode && error) || text(record.message) || fallbackFor(status, fallback)
  return {
    status,
    message,
    code: text(record.code) || (isCode ? error : undefined),
    ref: text(record.ref) || undefined,
    fieldErrors,
    detail: text(record.detail) || undefined,
  }
}

function fallbackFor(status: number, fallback: string): string {
  if (status === 401) return "Your sign-in has expired. Sign in again, then retry. Nothing was saved."
  if (status === 403) return "You don't have access to do this. Ask an admin if you need it."
  if (status === 404) return "This record no longer exists. Refresh the page."
  if (status === 413) return "The file is too large to upload."
  if (status === 504 || status === 408) return "This took too long and stopped. Try again in a minute."
  return fallback
}

export async function readApiError(response: Pick<Response, "status" | "json">, fallback: string): Promise<ApiFailure> {
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  return apiFailureFromBody(response.status, body, fallback)
}

/** The message with its reference: "… Nothing was saved. Ref 7F3KQ2". */
export function failureText(failure: Pick<ApiFailure, "message" | "ref">): string {
  return failure.ref ? `${failure.message} Ref ${failure.ref}` : failure.message
}


/**
 * The refusal's field errors for the fields this form has, the first one
 * ending with "Nothing was saved. Ref 7F3KQ2" (Q858, Q859). Empty when the
 * form has none of them, so the caller shows the notice instead.
 */
export function fieldErrorsOnForm(failure: Pick<ApiFailure, "fieldErrors" | "ref">, fields: readonly string[]): Record<string, string> {
  const shown = Object.entries(failure.fieldErrors).filter(([name, message]) => message && fields.includes(name))
  return Object.fromEntries(
    shown.map(([name, message], index) => [name, index === 0 ? failureText({ message: `${message} Nothing was saved.`, ref: failure.ref }) : message]),
  )
}
