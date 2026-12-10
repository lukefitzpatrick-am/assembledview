import { head } from "@vercel/blob"
import { NextRequest, NextResponse } from "next/server"

import type { CampaignBriefFile } from "@/db/schema"
import { withAdminAudit } from "@/lib/audit/adminAudit"
import { briefBlobPrefix, fileCampaignBriefs, isBriefPathFor } from "@/lib/campaignSetup/briefFiles.server"
import { getShell, saveBriefFiles } from "@/lib/campaignSetup/store.server"
import { BRIEF_MAX_FILES, briefFileProblem } from "@/lib/campaignSetup/validate"
import { safeErrorMessage } from "@/lib/db/pgError"
import { isFeatureOn } from "@/lib/features/server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Create campaign (phase A), admin only, switch campaign_shell_create.
 *   POST { mba, add: [{ pathname, name }] }  record brief files already uploaded to Blob
 *   POST { mba, file: true }                 file the held briefs into 01. Brief (after Teams is linked)
 * Held copies are kept after filing (Q334); nothing is deleted.
 */
async function handlePOST(request: NextRequest) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  if (!(await isFeatureOn("campaign_shell_create"))) return NextResponse.json({ error: "Not found" }, { status: 404 })
  const body = (await request.json().catch(() => null)) as { mba?: unknown; add?: unknown; file?: unknown } | null
  const mba = typeof body?.mba === "string" ? body.mba.trim().toLowerCase() : ""
  if (!mba) return NextResponse.json({ error: "mba is required." }, { status: 400 })
  try {
    if (body?.file === true) {
      const out = await fileCampaignBriefs(mba)
      if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status })
      return NextResponse.json(out)
    }
    const shell = await getShell(mba)
    if (!shell) return NextResponse.json({ error: "Campaign not found." }, { status: 404 })
    const add = Array.isArray(body?.add) ? body.add : []
    if (add.length === 0) return NextResponse.json({ error: "Nothing to add." }, { status: 400 })
    if (shell.briefFiles.length + add.length > BRIEF_MAX_FILES) return NextResponse.json({ error: `At most ${BRIEF_MAX_FILES} brief files.` }, { status: 400 })
    const files: CampaignBriefFile[] = [...shell.briefFiles]
    for (const raw of add) {
      const r = (raw ?? {}) as { pathname?: unknown; name?: unknown }
      const pathname = typeof r.pathname === "string" ? r.pathname : ""
      const name = typeof r.name === "string" ? r.name.trim() : ""
      if (!isBriefPathFor(pathname, mba) || !name) return NextResponse.json({ error: `Not a brief of this campaign: ${pathname}` }, { status: 400 })
      if (files.some((f) => f.pathname === pathname)) continue
      const meta = await head(pathname).catch(() => null)
      if (!meta) return NextResponse.json({ error: `${name} was not found in storage. Upload it again.` }, { status: 400 })
      const problem = briefFileProblem(name, meta.size)
      if (problem) return NextResponse.json({ error: problem }, { status: 400 })
      files.push({ name, pathname, size: meta.size, contentType: meta.contentType, uploadedAt: new Date().toISOString(), filedAt: null })
    }
    await saveBriefFiles(mba, files)
    return NextResponse.json({ ok: true, files, prefix: briefBlobPrefix(mba) })
  } catch (err) {
    console.error("[api/campaigns/setup/briefs]", err)
    return NextResponse.json({ error: safeErrorMessage(err) }, { status: 500 })
  }
}

export const POST = withAdminAudit(handlePOST)
