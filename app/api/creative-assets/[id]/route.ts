import { NextRequest, NextResponse } from "next/server"
import { del } from "@vercel/blob"
import { auth0 } from "@/lib/auth0"
import { checkClientMbaAccess } from "@/lib/auth/checkClientMbaAccess"
import { getUserRoles } from "@/lib/rbac"
import {
  getById,
  remove,
  update,
  XanoCreativeAssetError,
} from "@/lib/creative/xanoCreativeAssets"
import { validateCreativeAssetPatch } from "@/lib/creative/types"
import { isCreativeBlobForMba } from "@/lib/creative/blobOwnership"
import { withAdminAudit } from "@/lib/audit/adminAudit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

function xanoErrorResponse(error: unknown): NextResponse {
  if (error instanceof XanoCreativeAssetError) {
    if (error.status === 401) {
      return NextResponse.json({ error: "Xano unauthorized" }, { status: 401 })
    }
    return NextResponse.json({ error: error.message }, { status: 502 })
  }
  console.error("creative-assets [id] route:", error)
  return NextResponse.json({ error: "Internal server error" }, { status: 500 })
}

function parseId(raw: string): number | null {
  const id = Number(raw)
  if (!Number.isFinite(id) || id <= 0) return null
  return id
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth0.getSession(request)
    if (!session?.user) {
      return NextResponse.json({ error: "unauthorised" }, { status: 401 })
    }

    const { id: idRaw } = await params
    const id = parseId(idRaw)
    if (!id) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 })
    }

    const row = await getById(id)
    if (!row) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    // SEC-G: all roles through checkClientMbaAccess (admin unscoped in helper).
    const access = await checkClientMbaAccess(request, row.mba_number)
    if (!access.ok) return access.response

    return NextResponse.json(row)
  } catch (error) {
    return xanoErrorResponse(error)
  }
}

async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth0.getSession(request)
    if (!session?.user) {
      return NextResponse.json({ error: "unauthorised" }, { status: 401 })
    }

    const { id: idRaw } = await params
    const id = parseId(idRaw)
    if (!id) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 })
    }

    const existing = await getById(id)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    // SEC-G: all roles through checkClientMbaAccess (admin unscoped in helper).
    const access = await checkClientMbaAccess(request, existing.mba_number)
    if (!access.ok) return access.response

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }

    const parsed = validateCreativeAssetPatch(body)
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 })
    }

    const row = await update(id, parsed.value)
    return NextResponse.json(row)
  } catch (error) {
    return xanoErrorResponse(error)
  }
}

async function handleDELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth0.getSession(request)
    if (!session?.user) {
      return NextResponse.json({ error: "unauthorised" }, { status: 401 })
    }

    // Staff only: a session with no recognised role is refused too.
    const roles = getUserRoles(session.user)
    if (!roles.includes("admin")) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 })
    }

    const { id: idRaw } = await params
    const id = parseId(idRaw)
    if (!id) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 })
    }

    const existing = await getById(id)
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 })
    }

    // SEC-A: a row that points outside its campaign folder loses only the row;
    // the file it names belongs to something else and is never deleted here.
    if (!isCreativeBlobForMba(existing, existing.mba_number)) {
      console.warn("[creative-assets] row outside its folder, blob kept", { id })
      await remove(id)
      return NextResponse.json({ success: true })
    }

    try {
      await del(existing.blob_url)
    } catch (blobError) {
      console.error("[creative-assets] blob delete failed", {
        id,
        blob_url: existing.blob_url,
        blobError,
      })
      return NextResponse.json({ error: "Failed to delete blob" }, { status: 502 })
    }

    await remove(id)
    return NextResponse.json({ success: true })
  } catch (error) {
    return xanoErrorResponse(error)
  }
}

export const PATCH = withAdminAudit(handlePATCH)
export const DELETE = withAdminAudit(handleDELETE)
