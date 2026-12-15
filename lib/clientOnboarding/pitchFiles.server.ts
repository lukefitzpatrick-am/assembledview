/**
 * CC4c (Q326, Q330): a client set up from a won opportunity can have AVA read the
 * pitch files in the New Business folder. Reads only: nothing in Microsoft 365 is
 * copied, moved or changed here (copying to the client's Team is clientTeam.server).
 */
import "server-only"

import { eq } from "drizzle-orm"

import { getDb } from "@/db"
import { clientSetups } from "@/db/schema"
import { prefillFileProblem } from "@/lib/campaignSetup/avaPrefill"
import { pitchFileChoices, type PitchFile } from "@/lib/clientOnboarding/details"
import { readDocument, type DetailsResult } from "@/lib/clientOnboarding/details.server"
import { provisioningClients } from "@/lib/m365/links/create.server"
import { GraphReadError } from "@/lib/m365/links/graph"
import { getOpportunity } from "@/lib/newBusiness/store.server"
import { listChannelFiles, NB_SITE_PATH } from "@/lib/newBusiness/teams.server"

type Fail = { ok: false; status: number; error: string }

/** The readable files in the client's won opportunity folder. */
export async function listPitchFiles(clientId: number): Promise<{ ok: true; files: PitchFile[] } | Fail> {
  const db = getDb()
  const [setup] = await db.select({ opportunityId: clientSetups.opportunityId }).from(clientSetups).where(eq(clientSetups.clientId, clientId)).limit(1)
  if (!setup?.opportunityId) return { ok: false, status: 404, error: "This client was not set up from a won opportunity." }
  const opp = await getOpportunity(db, setup.opportunityId)
  if (!opp?.row.folderItemId) return { ok: false, status: 404, error: "The opportunity has no Teams folder to read." }
  const listed = await listChannelFiles(opp.row.folderItemId)
  return listed.ok ? { ok: true, files: pitchFileChoices(listed.items) } : listed
}

/** AVA reads one listed pitch file for client details. Only an id from the listing is read. */
export async function readPitchFile(clientId: number, clientName: string, itemId: string): Promise<DetailsResult> {
  const listed = await listPitchFiles(clientId)
  if (!listed.ok) return listed
  if (!listed.files.some((f) => f.id === itemId)) return { ok: false, status: 404, error: "That file is not in the opportunity's folder." }
  // The writer client: the New Business site grant is on the provisioning app, which listChannelFiles reads with too.
  const { writer } = provisioningClients()
  let file: { name: string; bytes: Uint8Array }
  try {
    file = await writer.downloadFile(await writer.siteId(NB_SITE_PATH), itemId, 4 * 1024 * 1024)
  } catch (err) {
    if (err instanceof GraphReadError) return { ok: false, status: err.status === 413 ? 400 : 502, error: err.message }
    throw err
  }
  const problem = prefillFileProblem(file.name, file.bytes.byteLength)
  if (problem) return { ok: false, status: 400, error: problem }
  return readDocument(clientName, file.name, Buffer.from(file.bytes))
}
