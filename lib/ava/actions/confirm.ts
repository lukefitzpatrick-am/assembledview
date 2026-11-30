/**
 * Confirm one AVA proposal (R4). Called only by POST /api/ava/actions/confirm
 * after its role check. Order: the switch, the signed token (this person, not
 * expired), a claim on the proposal hash in ava_action_log (one apply per
 * proposal), then the app's own writer, then the result in the log.
 */
import "server-only"

import { isFeatureOn } from "@/lib/features/server"

import { claimProposal, finishAction } from "./actionLog"
import { createTaskFromAvaProposal, type CodexTaskResult } from "./codexTask"
import type { CodexTaskProposal } from "./types"
import { verifyProposal, type VerifiedProposal } from "./proposalToken"

export type ConfirmOutcome =
  | { status: 200; body: { ok: true; action: "codex_task_create"; taskId: number; href: string } }
  | { status: 400 | 403 | 404 | 409 | 410 | 422; body: { ok: false; error: string; message: string } }

export type ConfirmDeps = {
  switchOn: () => Promise<boolean>
  verify: (token: unknown, who: { sub: string }) => VerifiedProposal<CodexTaskProposal>
  claim: typeof claimProposal
  finish: typeof finishAction
  createTask: (p: CodexTaskProposal, actorEmail: string) => Promise<CodexTaskResult>
}

const LIVE: ConfirmDeps = {
  switchOn: () => isFeatureOn("ava_task_proposals"),
  verify: (token, who) => verifyProposal<CodexTaskProposal>(token, who),
  claim: claimProposal,
  finish: finishAction,
  createTask: createTaskFromAvaProposal,
}

const fail = (status: 400 | 403 | 404 | 409 | 410 | 422, error: string, message: string): ConfirmOutcome => ({
  status,
  body: { ok: false, error, message },
})

export async function confirmAvaAction(
  token: unknown,
  who: { sub: string; email: string },
  deps: ConfirmDeps = LIVE,
): Promise<ConfirmOutcome> {
  if (!(await deps.switchOn())) return fail(404, "off", "Ava task proposals are turned off.")
  const verified = deps.verify(token, { sub: who.sub })
  if (!verified.ok) {
    if (verified.reason === "expired") return fail(410, "expired", "This proposal is more than 30 minutes old. Ask Ava again.")
    if (verified.reason === "not_yours") return fail(403, "not_yours", "This proposal was made for someone else.")
    return fail(400, "invalid", "This proposal can't be read. Ask Ava again.")
  }
  const { payload, hash } = verified
  if (payload.action !== "codex_task_create") return fail(400, "invalid", "Ava can't do that action.")
  const me = who.email.trim().toLowerCase()
  const logId = await deps.claim({
    action: payload.action,
    hash,
    ask: payload.ask,
    proposal: payload.data,
    proposedByEmail: payload.email,
    confirmedByEmail: me,
  })
  if (logId == null) return fail(409, "already_done", "This task was already created.")
  try {
    const result = await deps.createTask(payload.data, me)
    if (!result.ok) {
      await deps.finish(logId, { status: "refused", error: result.error })
      return fail(422, "refused", result.error)
    }
    await deps.finish(logId, { status: "applied", resultRef: `task:${result.id}` })
    return { status: 200, body: { ok: true, action: "codex_task_create", taskId: result.id, href: `/tasks/${result.id}` } }
  } catch (err) {
    await deps.finish(logId, { status: "failed", error: err instanceof Error ? err.message : String(err) })
    throw err
  }
}
