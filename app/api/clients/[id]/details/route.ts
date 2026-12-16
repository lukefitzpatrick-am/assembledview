import { eq } from "drizzle-orm"
import { NextRequest, NextResponse } from "next/server"

import { getDb } from "@/db"
import { clients } from "@/db/schema"
import { prefillFileProblem } from "@/lib/campaignSetup/avaPrefill"
import { checkAbn, readDocument, scanWebsite, type DetailsResult } from "@/lib/clientOnboarding/details.server"
import { checkAdCopyRateLimit } from "@/lib/creative/adCopy/rateLimit"
import { listPitchFiles, readPitchFile } from "@/lib/clientOnboarding/pitchFiles.server"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * CC3 (Q541, Q542): AVA suggests a client's details. Admin only, like the client hub. Saves nothing:
 * the Onboarding tab shows each suggestion with its source and a person saves through the client PATCH.
 *   POST { action: "scan", url }   the client's own website, up to 10 pages
 *   POST { action: "abn", abn }    the government ABN register
 *   POST multipart file            one document (pdf, docx, pptx, xlsx, eml, png, jpg)
 *   POST { action: "pitch_files" }         CC4c: readable files in the won opportunity's folder (reads only)
 *   POST { action: "pitch_file", itemId }  CC4c: AVA reads one of those files
 */
type Ctx = { params: Promise<{ id: string }> }

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const answer = (r: DetailsResult) => (r.ok ? NextResponse.json(r) : bad(r.error, r.status))

export async function POST(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = Number((await params).id)
  if (!Number.isInteger(clientId) || clientId <= 0) return bad("Invalid client id")
  const who = gate.session?.user?.sub || gate.session?.user?.email || "anonymous"

  try {
    const [client] = await getDb().select({ name: clients.mpClientName }).from(clients).where(eq(clients.id, clientId)).limit(1)
    if (!client) return bad("Client not found.", 404)
    const clientName = client.name ?? ""
    if (!checkAdCopyRateLimit(`client-details:${who}`).ok) return bad("Too many reads in a minute. Try again shortly.", 429)
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const file = (await request.formData().catch(() => null))?.get("file")
      if (!(file instanceof File)) return bad("No file.")
      const problem = prefillFileProblem(file.name, file.size)
      if (problem) return bad(problem)
      return answer(await readDocument(clientName, file.name, Buffer.from(await file.arrayBuffer())))
    }
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (body?.action === "pitch_files") {
      const r = await listPitchFiles(clientId)
      return r.ok ? NextResponse.json(r) : bad(r.error, r.status)
    }
    if (body?.action === "pitch_file") {
      const itemId = typeof body.itemId === "string" ? body.itemId.trim() : ""
      if (!itemId || itemId.length > 200) return bad("Pick a file.")
      return answer(await readPitchFile(clientId, clientName, itemId))
    }
    if (body?.action === "abn") return answer(await checkAbn(typeof body.abn === "string" ? body.abn : ""))
    if (body?.action === "scan") {
      const url = typeof body.url === "string" ? body.url.trim() : ""
      if (!url || url.length > 300) return bad("Paste the client's website address.")
      return answer(await scanWebsite(clientName, url))
    }
    return bad("Unknown action.")
  } catch (err) {
    console.error("[api/clients/details POST]", err)
    // Name the AI service's status so a refused call is not mistaken for a site problem.
    const status = (err as { status?: unknown } | null)?.status
    const why = typeof status === "number" ? ` (the AI service answered ${status})` : ""
    return bad(`AVA could not read that right now${why}. Fill the details by hand, or try again later.`, 502)
  }
}
