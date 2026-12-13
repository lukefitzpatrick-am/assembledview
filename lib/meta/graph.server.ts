import "server-only"

import { createHmac } from "node:crypto"

import { FACEBOOK_GRAPH_URL } from "@/lib/config/endpoints"

/**
 * Read-only Meta Graph (Marketing API) client for the Meta ad builder (phase 0).
 * GET only. The token is a system user token of the Assembled Media business:
 * a real secret, server side only, never sent to the browser or logged.
 */
export const META_GRAPH_VERSION = "v27.0"
const MAX_PAGES = 10
const TIMEOUT_MS = 20_000

export class MetaGraphError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | null,
    message: string,
  ) {
    super(message)
    this.name = "MetaGraphError"
  }
}

export function metaGraphToken(): string | null {
  return process.env.META_SYSTEM_USER_TOKEN?.trim() || null
}

/** appsecret_proof, sent when META_APP_SECRET is set (Meta's "Require app secret" setting). */
function proof(token: string): string | null {
  const secret = process.env.META_APP_SECRET?.trim()
  return secret ? createHmac("sha256", secret).update(token).digest("hex") : null
}

async function getJson(url: URL, token: string): Promise<Record<string, unknown>> {
  // Never follow a paging link off Meta's host: the token goes with every call.
  if (url.origin !== new URL(FACEBOOK_GRAPH_URL).origin) throw new MetaGraphError(0, null, "Unexpected paging host")
  const p = proof(token)
  if (p) url.searchParams.set("appsecret_proof", p)
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok || body.error) {
    const err = (body.error ?? {}) as { message?: string; code?: number }
    throw new MetaGraphError(res.status, err.code ?? null, err.message || `HTTP ${res.status}`)
  }
  return body
}

function graphUrl(path: string, params: Record<string, string>): URL {
  const url = new URL(`${FACEBOOK_GRAPH_URL}/${META_GRAPH_VERSION}/${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return url
}

/** One object. */
export async function metaGetObject<T>(token: string, path: string, params: Record<string, string>): Promise<T> {
  return (await getJson(graphUrl(path, params), token)) as T
}

/**
 * A list edge, following `paging.next` up to MAX_PAGES; `truncated` when more pages were left.
 * shortcut: no retry or back-off on rate limits (codes 17, 80004); the error is shown. Add back-off with the push phase.
 */
export async function metaGetList<T>(
  token: string,
  path: string,
  params: Record<string, string>,
): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = []
  let url: URL | null = graphUrl(path, { limit: "200", ...params })
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const body = await getJson(url, token)
    items.push(...((body.data as T[] | undefined) ?? []))
    const next = (body.paging as { next?: string } | undefined)?.next
    url = next ? new URL(next) : null
  }
  return { items, truncated: url != null }
}
