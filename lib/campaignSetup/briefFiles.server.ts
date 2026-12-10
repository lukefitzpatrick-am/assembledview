/**
 * Create campaign (phase A, call 3): brief files dropped in at Create are held
 * in private Blob under campaign-setup/<mba>/ and filed into the campaign's
 * "01. Brief" folder once its channel folder is linked (made by Set up in
 * Teams, or linked by hand). Never overwrites: a taken name gets " (2)".
 * AV keeps its own copy after filing and marks it filed (Q334): nothing is
 * deleted from Blob.
 */
import "server-only"

import { and, eq, isNull } from "drizzle-orm"

import { getDb } from "@/db"
import { m365Links, type CampaignBriefFile } from "@/db/schema"
import { getShell, saveBriefFiles } from "@/lib/campaignSetup/store.server"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { missingWriteEnv, provisioningClients } from "@/lib/m365/links/create.server"
import { sitePathOf } from "@/lib/m365/links/scan"
import type { GraphWriter } from "@/lib/m365/links/write"

export const BRIEF_FOLDER = "01. Brief"
export const briefBlobPrefix = (mba: string) => `campaign-setup/${mba.trim().toLowerCase()}/`

/** Pure: is this Blob pathname a brief of this campaign (inside its folder, no dot segments)? */
export function isBriefPathFor(pathname: string, mba: string): boolean {
  const prefix = briefBlobPrefix(mba)
  if (!pathname.startsWith(prefix)) return false
  const rest = pathname.slice(prefix.length)
  return rest.length > 0 && !rest.includes("/") && !rest.includes("..") && !rest.includes("\\")
}

export type FileDeps = {
  writer: Pick<GraphWriter, "siteId" | "ensureFolder" | "uploadNewFile">
  readBlob(pathname: string): Promise<Uint8Array | null>
  save(files: CampaignBriefFile[]): Promise<void>
  now(): string
}

/**
 * Files every brief not yet filed. Saves after each file, so a stop part way
 * keeps what landed. One failed file is marked with its error and the rest go on.
 */
export async function fileBriefsWith(
  files: CampaignBriefFile[],
  target: { sitePath: string; campaignFolderId: string },
  d: FileDeps,
): Promise<{ filed: number; failed: number; files: CampaignBriefFile[] }> {
  const out = files.map((f) => ({ ...f }))
  const todo = out.filter((f) => !f.filedAt)
  if (todo.length === 0) return { filed: 0, failed: 0, files: out }
  const siteId = await d.writer.siteId(target.sitePath)
  const brief = await d.writer.ensureFolder(siteId, target.campaignFolderId, BRIEF_FOLDER)
  let filed = 0
  let failed = 0
  for (const f of todo) {
    try {
      const bytes = await d.readBlob(f.pathname)
      if (!bytes) throw new Error("The held copy could not be read.")
      const up = await d.writer.uploadNewFile(siteId, brief.id, f.name, bytes)
      f.filedAt = d.now()
      f.filedName = up.name
      f.filedWebUrl = up.webUrl || null
      f.filedError = null
      filed++
    } catch (err) {
      f.filedError = (err instanceof Error ? err.message : "Could not file it.").slice(0, 500)
      failed++
    }
    await d.save(out)
  }
  return { filed, failed, files: out }
}

export type FileOutcome = { ok: true; filed: number; failed: number; files: CampaignBriefFile[] } | { ok: false; status: number; error: string }

export async function fileCampaignBriefs(mba: string): Promise<FileOutcome> {
  const shell = await getShell(mba)
  if (!shell) return { ok: false, status: 404, error: "Campaign not found." }
  if (!shell.briefFiles.some((f) => !f.filedAt)) return { ok: true, filed: 0, failed: 0, files: shell.briefFiles }
  const missing = missingWriteEnv()
  if (missing.length) return { ok: false, status: 503, error: `Filing the brief needs the provisioning certificate. Missing: ${missing.join(", ")}.` }
  const [link] = await getDb()
    .select({ itemId: m365Links.itemId, webUrl: m365Links.webUrl, status: m365Links.status })
    .from(m365Links)
    .where(and(isNull(m365Links.archivedAt), eq(m365Links.recordType, "campaign"), eq(m365Links.recordKey, shell.mba.toLowerCase())))
    .limit(1)
  const sitePath = sitePathOf(link?.webUrl)
  if (!link?.itemId || link.status !== "ready" || !sitePath) return { ok: false, status: 409, error: "The campaign isn't linked to its Teams folder yet." }
  const { writer } = provisioningClients()
  const r = await fileBriefsWith(shell.briefFiles, { sitePath, campaignFolderId: link.itemId }, {
    writer,
    async readBlob(pathname) {
      const got = await getPrivateBlob(pathname)
      if (!got || got.statusCode !== 200 || !got.stream) return null
      return new Uint8Array(await new Response(got.stream).arrayBuffer())
    },
    save: (files) => saveBriefFiles(shell.mba, files),
    now: () => new Date().toISOString(),
  })
  return { ok: true, ...r }
}
