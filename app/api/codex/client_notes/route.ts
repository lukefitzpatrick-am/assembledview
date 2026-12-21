import { NextResponse } from "next/server"
import { listClientNotes } from "@/lib/codex/repo"
import { codexFlagGuard, requireCodexInternalAccess } from "../_shared"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"

export async function GET(request: Request) {
  const flag = await codexFlagGuard()
  if (flag) return flag

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error

  try {
    const url = new URL(request.url)
    const clientIdRaw = url.searchParams.get("client_id")
    const clientId =
      clientIdRaw != null && clientIdRaw !== ""
        ? Number(clientIdRaw)
        : undefined

    const data = await listClientNotes({
      clientId:
        clientId != null && Number.isFinite(clientId) ? clientId : undefined,
      mbaNumber: url.searchParams.get("mba_number") || undefined,
      meetingBefore: url.searchParams.get("meeting_before") || undefined,
      meetingAfter: url.searchParams.get("meeting_after") || undefined,
      page: Number(url.searchParams.get("page") || 1),
      perPage: Number(url.searchParams.get("per_page") || 50),
    })

    return NextResponse.json(data)
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Load client notes", saved: "read" })
  }
}
