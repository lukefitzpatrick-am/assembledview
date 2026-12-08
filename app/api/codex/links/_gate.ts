/** Codex links route helpers (roadmap phase 1). The gates stay inline in each handler. */
import type { NextResponse } from "next/server"
import { jsonError } from "../_shared"

/** A positive whole number id from a route segment, else null. */
export function linkRouteId(raw: string): number | null {
  return /^[1-9]\d{0,15}$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null
}

/** 500 without detail; the error goes to the log. */
export function linksErrorResponse(error: unknown, action: string): NextResponse {
  console.error(`Codex links ${action} failed:`, error)
  return jsonError(500, "links_failed", "Links failed. Try again.")
}
