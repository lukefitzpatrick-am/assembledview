/**
 * Confirm one AVA proposal (R4). Called only by POST /api/ava/actions/confirm
 * after its role check. Order: the switch, the signed token (this person, not
 * expired), a claim on the proposal hash in ava_action_log (one apply per
 * proposal), then the app's own writer, then the result in the log.
 */
import "server-only"

import { isFeatureOn } from "@/lib/features/server"

import { claimedStatus, claimProposal, finishAction } from "./actionLog"
import type { ClientBrainResult } from "./clientBrain"
import { createTaskFromAvaProposal, type CodexTaskResult } from "./codexTask"
import type { MailDraftResult } from "./mailDraft"
import type { ClientBrainProposal, CodexTaskProposal, MailDraftProposal } from "./types"
import { verifyProposal, type AvaActionName, type VerifiedProposal } from "./proposalToken"

export type ConfirmOutcome =
  | { status: 200; body: { ok: true; action: AvaActionName; href: string | null } }
  | { status: 400 | 403 | 404 | 409 | 410 | 422; body: { ok: false; error: string; message: string } }

export type ConfirmDeps = {
  switchOn: (action: AvaActionName) => Promise<boolean>
  verify: (token: unknown, who: { sub: string }) => VerifiedProposal<CodexTaskProposal | MailDraftProposal | ClientBrainProposal>
  claim: typeof claimProposal
  claimedStatus: typeof claimedStatus
  finish: typeof finishAction
  createTask: (p: CodexTaskProposal, actorEmail: string) => Promise<CodexTaskResult>
  saveDraft: (p: MailDraftProposal, request: Request) => Promise<MailDraftResult>
  saveBrain: (p: ClientBrainProposal) => Promise<ClientBrainResult>
}

/** Each action has its own switch (R4, R8). A brain save has none (Q82): it replaced the direct save. */
const ACTION_SWITCH: Record<AvaActionName, Parameters<typeof isFeatureOn>[0] | null> = {
  codex_task_create: "ava_task_proposals",
  m365_mail_draft: "ava_mail_drafts",
  client_brain_save: null,
}

type Applied = { ok: true; resultRef: string; href: string | null } | { ok: false; error: string }

const LIVE: ConfirmDeps = {
  switchOn: async (action) => {
    const key = ACTION_SWITCH[action]
    return key == null || isFeatureOn(key)
  },
  verify: (token, who) => verifyProposal<CodexTaskProposal | MailDraftProposal | ClientBrainProposal>(token, who),
  claim: claimProposal,
  claimedStatus,
  finish: finishAction,
  createTask: createTaskFromAvaProposal,
  // Lazy: the Graph token module pulls in the Auth0 client.
  saveDraft: async (p, request) => {
    const { saveOutlookDraft } = await import("./mailDraft")
    return saveOutlookDraft(p, request)
  },
  saveBrain: async (p) => {
    const { saveClientBrainFromProposal } = await import("./clientBrain")
    return saveClientBrainFromProposal(p)
  },
}

const fail = (status: 400 | 403 | 404 | 409 | 410 | 422, error: string, message: string): ConfirmOutcome => ({
  status,
  body: { ok: false, error, message },
})

export async function confirmAvaAction(
  token: unknown,
  who: { sub: string; email: string },
  request: Request,
  deps: ConfirmDeps = LIVE,
): Promise<ConfirmOutcome> {
  const verified = deps.verify(token, { sub: who.sub })
  // The switch is checked before anything about the token is said.
  if (!verified.ok) {
    // A brain save has no switch, so the token's own reason is always said.
    if (verified.reason === "expired") return fail(410, "expired", "This proposal is more than 30 minutes old. Ask Ava again.")
    if (verified.reason === "not_yours") return fail(403, "not_yours", "This proposal was made for someone else.")
    return fail(400, "invalid", "This proposal can't be read. Ask Ava again.")
  }
  const { payload, hash } = verified
  if (!(payload.action in ACTION_SWITCH)) return fail(400, "invalid", "Ava can't do that action.")
  if (!(await deps.switchOn(payload.action))) return fail(404, "off", "This Ava action is turned off.")
  const me = who.email.trim().toLowerCase()
  const logId = await deps.claim({
    action: payload.action,
    hash,
    ask: payload.ask,
    proposal: payload.data,
    proposedByEmail: payload.email,
    confirmedByEmail: me,
  })
  if (logId == null) {
    // A proposal applies once. Only a row that applied (or is applying) means "already done".
    const prior = await deps.claimedStatus(hash)
    if (prior === "applied" || prior === "applying") return fail(409, "already_done", "This was already done.")
    return fail(409, "not_applied", "This proposal didn't go through, so it can't be used again. Ask Ava again.")
  }
  let applied: Applied
  try {
    applied =
      payload.action === "client_brain_save"
        ? await deps.saveBrain(payload.data as ClientBrainProposal).then((r): Applied =>
            r.ok ? { ok: true, resultRef: `client:${r.clientId}`, href: null } : r,
          )
        : payload.action === "m365_mail_draft"
        ? await deps.saveDraft(payload.data as MailDraftProposal, request).then((r): Applied =>
            r.ok ? { ok: true, resultRef: `outlook:${r.id}`, href: r.webLink } : r,
          )
        : await deps.createTask(payload.data as CodexTaskProposal, me).then((r): Applied =>
            r.ok ? { ok: true, resultRef: `task:${r.id}`, href: `/tasks/${r.id}` } : r,
          )
  } catch (err) {
    await deps.finish(logId, { status: "failed", error: err instanceof Error ? err.message : String(err) })
    throw err
  }
  if (!applied.ok) {
    await deps.finish(logId, { status: "refused", error: applied.error })
    return fail(422, "refused", applied.error)
  }
  // The write happened: a failed log write must not report it as not done.
  await deps.finish(logId, { status: "applied", resultRef: applied.resultRef }).catch((err) => {
    console.error("[ava] action log: applied but the log write failed", { logId, resultRef: applied.resultRef, err })
  })
  return { status: 200, body: { ok: true, action: payload.action, href: applied.href } }
}
