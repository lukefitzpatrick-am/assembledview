import { NextResponse } from "next/server"

import { MyHoursClient } from "@/lib/myhours/client"
import { ensureClientCampaignStructure } from "@/lib/myhours/ensureOneStructure"
import {
  claimTimeEntryProposal,
  listMyHoursLinks,
  listSameDayTimeEntries,
  loadTimeEntryProposal,
  loadTimeEntryProposalContext,
  saveMyHoursLink,
  updateTimeEntryProposal,
} from "@/lib/myhours/proposalRepo"
import { confirmTimeEntryProposal } from "@/lib/myhours/timeEntryProposals"
import {
  codexFlagGuard,
  jsonError,
  requireCodexInternalAccess,
  sessionEmail,
} from "../../../../_shared"

export const runtime = "nodejs"

type RouteContext = { params: Promise<{ id: string }> }

/** POST /api/codex/time/proposals/[id]/confirm */
export async function POST(request: Request, context: RouteContext) {
  const flag = await codexFlagGuard()
  if (flag) return flag

  const auth = await requireCodexInternalAccess(request)
  if ("error" in auth) return auth.error

  const actorEmail = sessionEmail(auth.session)
  if (!actorEmail) return jsonError(400, "email_required")

  const { id: rawId } = await context.params
  const proposalId = Number(rawId)
  if (!Number.isInteger(proposalId) || proposalId <= 0) {
    return jsonError(400, "invalid_id")
  }

  const client = new MyHoursClient({
    getApiKey: () => process.env.MYHOURS_API_KEY?.trim() ?? "",
  })

  try {
    const result = await confirmTimeEntryProposal(proposalId, actorEmail, {
      loadProposal: loadTimeEntryProposal,
      updateProposal: updateTimeEntryProposal,
      listUsers: () => client.listUsers(),
      ensureStructure: async (proposal) => {
        const proposalContext = await loadTimeEntryProposalContext(proposal.id)
        if (
          !proposalContext ||
          proposalContext.clientId == null ||
          !proposalContext.clientName?.trim()
        ) {
          return {
            ok: false,
            reason: `no client mapping for time-entry proposal ${proposal.id}`,
          }
        }
        return ensureClientCampaignStructure({
          clientId: proposalContext.clientId,
          clientName: proposalContext.clientName,
          mbaNumber: proposalContext.mbaNumber,
          campaignName: proposalContext.campaignName,
          client,
          loadLinks: listMyHoursLinks,
          saveLink: saveMyHoursLink,
        })
      },
      listSameDayEntries: listSameDayTimeEntries,
      createTimeLog: (input) => client.createTimeLog(input),
      claimProposal: (id, actor, nowIso, staleBeforeIso) =>
        claimTimeEntryProposal(id, actor, nowIso, staleBeforeIso),
      // C-48: on a stale claim, an earlier confirm's log is found live, not via the 6-hourly mirror.
      findExistingLog: async ({ userId, date, note }) => {
        const rows = await client.listActivity(date, date)
        const hit = rows.find(
          (row) =>
            Number(row.userId) === userId &&
            (row.note ?? "").trim() === note.trim()
        )
        return hit ? String(hit.logId) : null
      },
    })
    return NextResponse.json(result)
  } catch (error) {
    console.error("Failed to confirm time-entry proposal:", error)
    const message = error instanceof Error ? error.message : String(error)
    return NextResponse.json(
      {
        error: "Failed to confirm time-entry proposal",
        message,
      },
      // C-48: another confirm holds the claim, so this is a conflict, not a fault.
      { status: message.includes("is being confirmed") ? 409 : 500 }
    )
  }
}
