import { NextRequest, NextResponse } from "next/server"
import { requireRole } from "@/lib/requireRole"
import { checkMediaDetailsProxyPath } from "@/lib/security/proxyAllowlist"
import { logProxy403 } from "@/lib/security/logProxy403"
import { isReferenceTablePath } from "@/lib/data/referenceTables"
import { readReferenceMediaDetail } from "@/lib/data/readReferenceMediaDetail"
import {
  createReferenceMediaDetailPostgresFirst,
  isReferenceWritePath,
} from "@/lib/data/writeReferenceMediaDetail"
import { withAdminAudit } from "@/lib/audit/adminAudit"

type Params = { params: Promise<{ path: string[] }> }

/** SEC-1 / SEC-D: catch-all is staff-only — no client dashboard consumer. */
async function requireProxyStaff(request: Request, proxyPath: string) {
  const gate = await requireRole(request as NextRequest, ["admin"])
  if ("response" in gate) {
    if (gate.response.status === 403) {
      await logProxy403(request, proxyPath)
    }
    return gate.response
  }
  return null
}

async function proxyRequest(request: Request, { params }: Params, method: string) {
  const { path: parts } = await params
  const pathSegments = parts || []
  const path = pathSegments.join("/")
  const denied = await requireProxyStaff(request, path || "media-details")
  if (denied) return denied

  if (!path) {
    return NextResponse.json({ error: "Missing media detail path" }, { status: 400 })
  }

  const gate = checkMediaDetailsProxyPath(pathSegments, method)
  if (!gate.allowed) {
    console.warn(`[proxy-allowlist] blocked ${method} ${pathSegments.join("/")} (${gate.reason})`)
    return NextResponse.json({ error: "forbidden" }, { status: 403 })
  }

  // Reference-table GETs read Postgres.
  if (method === "GET" && pathSegments.length === 1 && isReferenceTablePath(pathSegments[0])) {
    try {
      const result = await readReferenceMediaDetail(pathSegments[0])
      if (typeof result.body === "string") {
        return new NextResponse(result.body, {
          status: result.status,
          headers: { "content-type": result.contentType || "text/plain" },
        })
      }
      return NextResponse.json(result.body, { status: result.status })
    } catch (error: any) {
      console.error("[media-details reference read] error", {
        path: pathSegments[0],
        error,
      })
      return NextResponse.json(
        {
          error: "Failed to read media details reference data",
          details: error?.message || "Unknown error",
        },
        { status: 500 }
      )
    }
  }

  if (method === "POST" && pathSegments.length === 1 && isReferenceWritePath(pathSegments[0])) {
    try {
      const raw = await request.text()
      const body =
        raw && raw.length > 0
          ? (JSON.parse(raw) as Record<string, unknown>)
          : ({} as Record<string, unknown>)
      const { row } = await createReferenceMediaDetailPostgresFirst(
        pathSegments[0],
        body
      )
      return NextResponse.json(row, { status: 201 })
    } catch (error: any) {
      console.error("[media-details reference write] error", {
        path: pathSegments[0],
        error,
      })
      const message = error instanceof Error ? error.message : String(error)
      if (message.startsWith("Missing required fields")) {
        return NextResponse.json({ error: message }, { status: 400 })
      }
      return NextResponse.json(
        {
          error: "Failed to write media details reference data",
          details: message,
        },
        { status: 500 }
      )
    }
  }

  return NextResponse.json(
    { error: "This media-details path has no Postgres handler", path },
    { status: 410 }
  )
}

export async function GET(request: Request, ctx: Params) {
  return proxyRequest(request, ctx, "GET")
}

async function handlePOST(request: Request, ctx: Params) {
  return proxyRequest(request, ctx, "POST")
}

async function handlePUT(request: Request, ctx: Params) {
  return proxyRequest(request, ctx, "PUT")
}

async function handlePATCH(request: Request, ctx: Params) {
  return proxyRequest(request, ctx, "PATCH")
}

async function handleDELETE(request: Request, ctx: Params) {
  return proxyRequest(request, ctx, "DELETE")
}

export const POST = withAdminAudit(handlePOST)
export const PUT = withAdminAudit(handlePUT)
export const PATCH = withAdminAudit(handlePATCH)
export const DELETE = withAdminAudit(handleDELETE)
