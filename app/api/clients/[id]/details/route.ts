import { readFile } from "node:fs/promises"
import path from "node:path"

import { eq } from "drizzle-orm"
import { NextRequest, NextResponse } from "next/server"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

import { getDb } from "@/db"
import { clients } from "@/db/schema"
import { prefillFileProblem } from "@/lib/campaignSetup/avaPrefill"
import { DETAIL_FIELDS } from "@/lib/clientOnboarding/details"
import { checkAbn, readDocument, scanWebsite, type DetailsResult } from "@/lib/clientOnboarding/details.server"
import { longDate } from "@/lib/clientOnboarding/contracts/fill"
import { buildFormDocx, formFileName } from "@/lib/clientOnboarding/form"
import { FORM_NAME } from "@/lib/clientOnboarding/formFields"
import { fileReturnedForm, listSavedForms, readSavedForm } from "@/lib/clientOnboarding/formFiling.server"
import { readFormAnswers } from "@/lib/clientOnboarding/forms.server"
import { readOnboarding } from "@/lib/clientOnboarding/store.server"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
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
 *   POST { action: "saved_forms" }         Q895: readable files in the client's Teams General > 07. Admin
 *   POST { action: "saved_form", itemId }  Q895: reads one of those (a form someone saved by hand)
 *   GET                            the client information form (.docx) with what AV already holds filled in
 * A returned client information form uploaded here is also filed into General > 07. Admin (Q895);
 * filing failing is reported as `filed` and never stops the read.
 */
type Ctx = { params: Promise<{ id: string }> }

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const answer = (r: DetailsResult) => (r.ok ? NextResponse.json(r) : bad(r.error, r.status))

/** The client information form to download and send (Q890 to Q897). AV never sends it (Q537). Reads only. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = Number((await params).id)
  if (!Number.isInteger(clientId) || clientId <= 0) return bad("Invalid client id")
  try {
    const [client] = await getDb().select().from(clients).where(eq(clients.id, clientId)).limit(1)
    if (!client) return bad("Client not found.", 404)
    const row = client as unknown as Record<string, unknown>
    const values: Record<string, string> = {}
    for (const [field] of DETAIL_FIELDS) {
      const v = row[field.replace(/_([a-z])/g, (_, x: string) => x.toUpperCase())]
      if (v !== null && v !== undefined && String(v).trim()) values[field] = String(v).trim()
    }
    const [answers, onboarding] = await Promise.all([readFormAnswers(clientId), readOnboarding(clientId)])
    Object.assign(values, answers)
    const today = getMelbourneTodayISO()
    const letterhead = await readFile(path.join(process.cwd(), "lib/clientOnboarding/contracts/assets", "Assembled-Media-Letterhead.dotx"))
    const bytes = await buildFormDocx(letterhead, {
      clientName: client.mpClientName ?? "",
      values,
      returnTo: onboarding?.setup?.leadEmail ?? null,
      dateText: longDate(today),
    })
    const name = formFileName(client.mpClientName ?? "", today)
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": contentDisposition("attachment", name),
        ...FILE_RESPONSE_HEADERS,
        "Cache-Control": "no-store",
      },
    })
  } catch (err) {
    console.error("[api/clients/details GET]", err)
    return bad(`The ${FORM_NAME.toLowerCase()} could not be made. Try again.`, 500)
  }
}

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
      const bytes = Buffer.from(await file.arrayBuffer())
      const r = await readDocument(clientName, file.name, bytes)
      if (!r.ok || !r.form) return answer(r)
      const actor = (gate.session?.user?.email ?? "").trim().toLowerCase() || who
      return NextResponse.json({ ...r, filed: await fileReturnedForm(clientId, file.name, bytes, actor) })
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
    if (body?.action === "saved_forms") {
      const r = await listSavedForms(clientId)
      return r.ok ? NextResponse.json(r) : bad(r.error, r.status)
    }
    if (body?.action === "saved_form") {
      const itemId = typeof body.itemId === "string" ? body.itemId.trim() : ""
      if (!itemId || itemId.length > 200) return bad("Pick a file.")
      return answer(await readSavedForm(clientId, clientName, itemId))
    }
    if (body?.action === "abn") return answer(await checkAbn(typeof body.abn === "string" ? body.abn : ""))
    if (body?.action === "scan") {
      const url = typeof body.url === "string" ? body.url.trim() : ""
      if (!url || url.length > 300) return bad("Paste the client's website address.")
      return answer(await scanWebsite(clientName, url))
    }
    return bad("Unknown action.")
  } catch (err) {
    // Q866: AVA busy or a set-up fault in plain words; a set-up fault is listed for admins on Admin > Errors.
    return apiErrorResponse(request, err, { action: "AVA fill client details", user: gate.session?.user ?? null, saved: "read" })
  }
}
