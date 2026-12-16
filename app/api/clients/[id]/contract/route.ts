import { NextRequest, NextResponse } from "next/server"

import { withAdminAudit } from "@/lib/audit/adminAudit"
import {
  archiveContractFile,
  contractDownload,
  copyableClients,
  copyTermsFrom,
  makeDrafts,
  readContract,
  startWithoutSigned,
  uploadSigned,
} from "@/lib/clientOnboarding/contracts.server"
import { CONTRACT_DOCUMENTS, type ContractDocument } from "@/lib/clientOnboarding/contracts/documents"
import { parseContractInput, realDay } from "@/lib/clientOnboarding/contracts/fill"
import { safeErrorMessage } from "@/lib/db/pgError"
import { contentDisposition, FILE_RESPONSE_HEADERS } from "@/lib/http/contentDisposition"
import { normaliseEmail } from "@/lib/email/address"
import { requireAdmin } from "@/lib/requireRole"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * A client's contract step (CC4, Q533 to Q537, Q576). Admin only, like the client hub. AV never sends a contract.
 *   GET                 drafts, signed copies and the override, plus the form's defaults
 *   GET ?file=<id>      download one file
 *   GET ?copy=list      other clients with an agreement draft (Q688 Copy from a client)
 *   GET ?copy=<id>      that client's deal terms (deal type, media rows, retainer, terms), not its parties
 *   POST { action: "draft", input, withAppointment }   fill and keep the agreement, terms (and letter)
 *   POST { action: "override", reason }                Start without signed contract
 *   POST { action: "archive", id }                     take a file or the override off the card
 *   POST multipart file, document, signedOn, signedBy  the signed copy (PDF); optional endDate, noticeDays (Q747)
 */
type Ctx = { params: Promise<{ id: string }> }

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function clientIdOf(params: Ctx["params"]): Promise<number | null> {
  const id = Number((await params).id)
  return Number.isInteger(id) && id > 0 ? id : null
}

export async function GET(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  try {
    const fileId = Number(request.nextUrl.searchParams.get("file"))
    if (request.nextUrl.searchParams.has("file")) {
      const file = Number.isInteger(fileId) && fileId > 0 ? await contractDownload(clientId, fileId) : null
      if (!file) return bad("File not found.", 404)
      return new NextResponse(file.body, {
        headers: {
          "Content-Type": file.type,
          "Content-Disposition": contentDisposition("attachment", file.name),
          "Cache-Control": "private, no-store",
          ...FILE_RESPONSE_HEADERS,
        },
      })
    }
    const copy = request.nextUrl.searchParams.get("copy")
    if (copy === "list") return NextResponse.json({ clients: await copyableClients(clientId) })
    if (copy !== null) {
      const from = Number(copy)
      const terms = Number.isInteger(from) && from > 0 && from !== clientId ? await copyTermsFrom(from) : null
      return terms ? NextResponse.json({ terms }) : bad("That client has no agreement draft to copy.", 404)
    }
    return NextResponse.json(await readContract(clientId))
  } catch (err) {
    console.error("[api/clients/contract GET]", err)
    return bad(safeErrorMessage(err), 500)
  }
}

async function handlePOST(request: NextRequest, { params }: Ctx) {
  const gate = await requireAdmin(request)
  if ("response" in gate) return gate.response
  const actor = normaliseEmail(gate.session?.user?.email)
  if (!actor) return bad("Your login has no email.")
  const clientId = await clientIdOf(params)
  if (!clientId) return bad("Invalid client id")
  try {
    let out
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const form = await request.formData().catch(() => null)
      if (!form) return bad("The upload did not arrive whole. Try again.")
      const file = form?.get("file")
      const document = String(form?.get("document") ?? "agreement") as ContractDocument
      const signedOn = String(form?.get("signedOn") ?? "")
      const signedBy = String(form?.get("signedBy") ?? "").trim().slice(0, 200)
      if (!(file instanceof File)) return bad("No file.")
      if (!CONTRACT_DOCUMENTS.includes(document)) return bad("Pick which document was signed.")
      if (!realDay(signedOn)) return bad("Give the date it was signed.")
      if (!signedBy) return bad("Say who signed for the client.")
      // Q747: an older contract's end date (and notice days) typed in with the signed copy, both optional.
      const endDate = document === "agreement" ? String(form?.get("endDate") ?? "") : ""
      const noticeText = document === "agreement" ? String(form?.get("noticeDays") ?? "").trim() : ""
      const noticeDays = noticeText ? Number(noticeText) : null
      if (endDate && (!realDay(endDate) || endDate <= signedOn)) return bad("The end date must be a real day after the date it was signed.")
      if (noticeDays !== null && (!Number.isInteger(noticeDays) || noticeDays < 1 || noticeDays > 365)) return bad("Notice is 1 to 365 days.")
      if (noticeDays !== null && !endDate) return bad("Give the end date with the notice days.")
      out = await uploadSigned({ clientId, document, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), signedOn, signedBy, endDate: endDate || null, noticeDays, actor })
    } else {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      if (body?.action === "draft") {
        const parsed = parseContractInput(body.input)
        if ("error" in parsed) return bad(parsed.error)
        out = await makeDrafts(clientId, parsed.input, body.withAppointment === true, actor)
      } else if (body?.action === "override") {
        const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : ""
        if (!reason) return bad("Say why work starts before the contract is signed.")
        out = await startWithoutSigned(clientId, reason, actor)
      } else if (body?.action === "archive") {
        const id = Number(body.id)
        if (!Number.isInteger(id) || id <= 0) return bad("Invalid file id")
        out = await archiveContractFile(clientId, id, actor)
      } else return bad("Unknown action.")
    }
    if (!out.ok) return bad(out.error, out.status)
    return NextResponse.json(out)
  } catch (err) {
    console.error("[api/clients/contract POST]", err)
    return bad(safeErrorMessage(err), 500)
  }
}

export const POST = withAdminAudit(handlePOST)
