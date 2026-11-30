import { NextRequest, NextResponse } from "next/server"

import { auth0 } from "@/lib/auth0"
import { logJob } from "@/lib/log"
import { recordWebVital } from "@/lib/vitals/store.server"
import { parseWebVital } from "@/lib/vitals/webVital"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MAX_BODY_BYTES = 2 * 1024

/**
 * POST /api/vitals — Core Web Vitals from signed-in browsers (H4 A), into our
 * own logs. No tenant data: a metric name, value, rating and the page path.
 * Any signed-in user (staff or client); nothing echoed back. Also stored by
 * route pattern in web_vitals (D6 A) for the daily ops-health summary.
 */
export async function POST(request: NextRequest) {
  const session = await auth0.getSession(request)
  if (!session?.user) return new NextResponse(null, { status: 401 })
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 413 })
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return new NextResponse(null, { status: 400 })
  }
  const vital = parseWebVital(body)
  if (!vital) return new NextResponse(null, { status: 400 })
  logJob("[web-vitals]", JSON.stringify(vital))
  await recordWebVital(vital)
  return new NextResponse(null, { status: 204 })
}
