/**
 * Create campaign (phase A, Q302): the campaign tasks made at Create, from the
 * Campaign profile, the early ones dated from the response due date
 * when given, else from the start. The response type picks the rows. A named
 * C-200 server writer (scripts/codex-boundary.mjs): the only caller is the
 * shell store, and only when the person ticked Make the campaign tasks.
 */
import "server-only"

import { seedTasksForCampaign } from "@/lib/codex/seedTasks"
import { profileForResponseType, type ResponseType } from "@/lib/campaignSetup/responseTypes"

export async function seedShellTasks(args: {
  mba: string
  clientId: number
  start: string
  end: string
  responseDue: string | null
  responseType: ResponseType
  actorEmail: string
}): Promise<number> {
  const r = await seedTasksForCampaign({
    mbaNumber: args.mba,
    clientId: args.clientId,
    campaignStart: args.start,
    campaignEnd: args.end,
    responseDue: args.responseDue,
    profile: profileForResponseType(args.responseType),
    actor: { email: args.actorEmail },
  })
  return r.created.length
}
