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
import { getShell, mutateBriefFiles } from "@/lib/campaignSetup/store.server"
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

/** A filing claim older than this is taken over (the run that held it died). */
export const FILING_STALE_MS = 10 * 60 * 1000

/** Waiting to be filed: not filed, not failed, and not claimed by a live run. "File the brief now" clears failures first (clearErrors). */
export function isWaiting(f: CampaignBriefFile, nowMs: number): boolean {
  if (f.filedAt || f.filedError) return false
  const t = f.filingStartedAt ? Date.parse(f.filingStartedAt) : Number.NaN
  return Number.isNaN(t) || nowMs - t > FILING_STALE_MS
}

/** Pure: claims the first waiting file. `retry` says an earlier run may have uploaded it before it died. */
export function claimNext(files: CampaignBriefFile[], now: string): { files: CampaignBriefFile[] | null; result: { file: CampaignBriefFile; retry: boolean } | null } {
  const nowMs = Date.parse(now)
  const f = files.find((x) => isWaiting(x, nowMs))
  if (!f) return { files: null, result: null }
  const retry = Boolean(f.filingStartedAt)
  f.filingStartedAt = now
  return { files, result: { file: { ...f }, retry } }
}

/** Pure: drops the failure mark on every unfiled file, so the next run tries them again. */
export function clearErrors(files: CampaignBriefFile[]): { files: CampaignBriefFile[] | null; result: null } {
  const failed = files.filter((f) => !f.filedAt && f.filedError)
  for (const f of failed) f.filedError = null
  return { files: failed.length ? files : null, result: null }
}

export type FileDeps = {
  writer: Pick<GraphWriter, "siteId" | "ensureFolder" | "uploadNewFile">
  readBlob(pathname: string): Promise<Uint8Array | null>
  /** Claims the next waiting file under the row lock (claimNext), or null when none. */
  claim(now: string): Promise<{ file: CampaignBriefFile; retry: boolean } | null>
  /** Records the outcome for one file under the row lock and drops its claim. */
  finish(pathname: string, patch: Partial<CampaignBriefFile>): Promise<void>
  /** Files still waiting after this run. */
  waiting(): Promise<number>
  now(): string
}

/**
 * Files at most `max` waiting briefs, one at a time, each claimed first so two
 * runs never upload the same file. One file per call by default, so a call
 * stays well inside the route's time limit; the page calls again while `more`.
 * A failed file is marked with its error and the run goes on.
 */
export async function fileBriefsWith(
  target: { sitePath: string; campaignFolderId: string },
  d: FileDeps,
  max = 1,
): Promise<{ filed: number; failed: number; more: boolean }> {
  let filed = 0
  let failed = 0
  let siteId: string | null = null
  let briefId: string | null = null
  for (let i = 0; i < max; i++) {
    const got = await d.claim(d.now())
    if (!got) return { filed, failed, more: false }
    const f = got.file
    try {
      if (!siteId || !briefId) {
        siteId = await d.writer.siteId(target.sitePath)
        briefId = (await d.writer.ensureFolder(siteId, target.campaignFolderId, BRIEF_FOLDER)).id
      }
      const bytes = await d.readBlob(f.pathname)
      if (!bytes) throw new Error("The held copy could not be read.")
      // After a run died mid-way, a file of the same name and size already there is that upload.
      const up = await d.writer.uploadNewFile(siteId, briefId, f.name, bytes, { adoptSameSize: got.retry })
      await d.finish(f.pathname, { filedAt: d.now(), filedName: up.name, filedWebUrl: up.webUrl || null, filedError: null, filingStartedAt: null })
      filed++
    } catch (err) {
      await d.finish(f.pathname, { filedError: (err instanceof Error ? err.message : "Could not file it.").slice(0, 500), filingStartedAt: null })
      failed++
    }
  }
  return { filed, failed, more: (await d.waiting()) > 0 }
}

export type FileOutcome = { ok: true; filed: number; failed: number; more: boolean } | { ok: false; status: number; error: string }

export async function fileCampaignBriefs(mba: string, opts: { retryFailed?: boolean } = {}): Promise<FileOutcome> {
  if (opts.retryFailed) await mutateBriefFiles(mba, clearErrors)
  const shell = await getShell(mba)
  if (!shell) return { ok: false, status: 404, error: "Campaign not found." }
  if (!shell.briefFiles.some((f) => !f.filedAt)) return { ok: true, filed: 0, failed: 0, more: false }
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
  const mbaKey = shell.mba
  const r = await fileBriefsWith({ sitePath, campaignFolderId: link.itemId }, {
    writer,
    async readBlob(pathname) {
      const got = await getPrivateBlob(pathname)
      if (!got || got.statusCode !== 200 || !got.stream) return null
      return new Uint8Array(await new Response(got.stream).arrayBuffer())
    },
    claim: async (now) => (await mutateBriefFiles(mbaKey, (files) => claimNext(files, now)))?.result ?? null,
    async finish(pathname, patch) {
      await mutateBriefFiles(mbaKey, (files) => {
        const f = files.find((x) => x.pathname === pathname)
        if (f) Object.assign(f, patch)
        return { files: f ? files : null, result: null }
      })
    },
    async waiting() {
      const now = Date.now()
      return (await mutateBriefFiles(mbaKey, (files) => ({ files: null, result: files.filter((f) => isWaiting(f, now)).length })))?.result ?? 0
    },
    now: () => new Date().toISOString(),
  })
  return { ok: true, ...r }
}
