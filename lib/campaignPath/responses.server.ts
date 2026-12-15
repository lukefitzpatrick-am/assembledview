/**
 * Campaign path phase D: the campaign's own Teams folder, read through the
 * provisioning app. Lists the response files in 04 and downloads one, only if
 * it sits in this campaign's 04 (an item id from anywhere else is refused).
 * Never writes, renames, moves or deletes anything here.
 */
import "server-only"

import { preflight, readyCampaignLink } from "@/lib/m365/links/campaignFolders.server"
import { provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import type { DriveChild, GraphWriter } from "@/lib/m365/links/write"
import { numberedFolder, responseFiles, SCHEDULE_MAX_BYTES, type ResponseFile } from "@/lib/campaignPath/responses"

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })
/** Partner subfolders read in 04: more than this and the rest are named as not read. */
const MAX_SUBFOLDERS = 30

export type CampaignFolder = { ok: true; writer: GraphWriter; siteId: string; folderId: string; children: DriveChild[]; webUrl: string }

/** The linked campaign folder and what is directly inside it. */
export async function openCampaignFolder(mba: string): Promise<CampaignFolder | Fail> {
  const pre = await preflight()
  if (pre) return pre
  const target = await readyCampaignLink(mba)
  if (!target) return fail(409, "This campaign isn't linked to its Teams folder. Set it up in Teams first.")
  const { writer } = provisioningClients()
  const siteId = await writer.siteId(target.sitePath)
  return { ok: true, writer, siteId, folderId: target.itemId, children: await writer.listChildren(siteId, target.itemId), webUrl: target.link.webUrl }
}

export const graphFail = (err: unknown, fallback: string): Fail =>
  fail(err instanceof GraphReadError ? (err.status === 429 ? 429 : err.status === 413 ? 413 : 502) : 502, err instanceof Error ? err.message : fallback)

export type ResponseList = { ok: true; folderUrl: string | null; files: ResponseFile[]; notRead: string[] } | Fail

/** The files in an open campaign folder's 04 (and one level of partner subfolders). */
export async function filesIn04(folder: CampaignFolder): Promise<{ folderUrl: string | null; files: ResponseFile[]; notRead: string[] }> {
  const r04 = numberedFolder(folder.children, 4)
  if (!r04) return { folderUrl: null, files: [], notRead: [] }
  const top = await folder.writer.listChildren(folder.siteId, r04.id)
  const subs = top.filter((c) => c.isFolder)
  const sub = new Map<string, DriveChild[]>()
  for (const s of subs.slice(0, MAX_SUBFOLDERS)) sub.set(s.id, await folder.writer.listChildren(folder.siteId, s.id))
  return { folderUrl: r04.webUrl, files: responseFiles(top, sub), notRead: subs.slice(MAX_SUBFOLDERS).map((s) => s.name) }
}

export async function listResponseFiles(mba: string): Promise<ResponseList> {
  try {
    const folder = await openCampaignFolder(mba)
    if (!folder.ok) return folder
    return { ok: true, ...(await filesIn04(folder)) }
  } catch (err) {
    return graphFail(err, "Could not read 04. Media Responses.")
  }
}

/** One response file's bytes, by item id, only from this campaign's 04. */
export async function readResponseFile(mba: string, itemId: string): Promise<{ ok: true; name: string; bytes: Buffer } | Fail> {
  try {
    const folder = await openCampaignFolder(mba)
    if (!folder.ok) return folder
    const file = (await filesIn04(folder)).files.find((f) => f.id === itemId)
    if (!file) return fail(404, "That file isn't in this campaign's 04. Media Responses. Reload the list.")
    if (file.problem) return fail(400, `${file.name}: ${file.problem}`)
    const got = await folder.writer.downloadFile(folder.siteId, itemId, SCHEDULE_MAX_BYTES)
    return { ok: true, name: got.name, bytes: Buffer.from(got.bytes) }
  } catch (err) {
    return graphFail(err, "Could not download the file.")
  }
}
