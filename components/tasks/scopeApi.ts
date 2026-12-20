import { formatCivilDate, isCivilDateISO } from "@/lib/dates/civil"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"
/**
 * Codex phase 3 screens (switch codex_notes): the small JSON helper the
 * notes, decisions and thread panels share. Tasks zone only.
 */
export type ScopeRef = { kind: "client" | "mba"; ref: string }

export type SendResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string; holderName: string | null }

export function scopeQuery(scope: ScopeRef): string {
  return `kind=${scope.kind}&ref=${encodeURIComponent(scope.ref)}`
}

/** One call to /api/codex/…; a refusal carries the server's message. */
export async function sendJson<T>(path: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET", body?: unknown): Promise<SendResult<T>> {
  try {
    const res = await fetch(`/api/codex/${path}`, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (res.ok) return { ok: true, data: json as T }
    return {
      ok: false,
      status: res.status,
      message: typeof json?.message === "string" ? json.message : "Something went wrong. Try again.",
      holderName: typeof json?.holder_name === "string" ? json.holder_name : null,
    }
  } catch {
    return { ok: false, status: 0, message: "Could not reach the server.", holderName: null }
  }
}

/** The server's notes on @ tokens it could not place, for a toast. */
export function unresolvedText(data: unknown): string | null {
  const list = (data as { unresolved_mentions?: Array<{ message?: string }> } | null)?.unresolved_mentions
  const lines = Array.isArray(list) ? list.map((u) => u.message).filter((m): m is string => typeof m === "string") : []
  return lines.length > 0 ? lines.join(" ") : null
}

export function whenLabel(iso: string | null | undefined): string {
  if (!iso) return ""
  if (iso.length === 10) return isCivilDateISO(iso) ? formatCivilDate(iso, { day: "numeric", month: "short", year: "numeric" }) : ""
  const d = new Date(iso.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"))
  if (Number.isNaN(d.getTime())) return ""
  return d.toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: BUSINESS_TZ })
}
