import type { TimeEntryProposalStatus } from "@/db/schema/myhours"
import type {
  CreateMyHoursTimeLogInput,
  MyHoursTimeLog,
  MyHoursUser,
} from "./client.js"
import {
  checkTimeEntryOverlap,
  type OverlapEntry,
  type OverlapProposal,
} from "./overlap.js"
import { normaliseEmail } from "@/lib/email/address"

export type TimeEntryProposal = {
  id: number
  sourceNoteId: number
  memberEmail: string
  entryDate: string
  durationMinutes: number
  note: string
  clientId: number | null
  mbaNumber: string | null
  myhoursProjectId: string | null
  myhoursTaskId: string | null
  myhoursLogId: string | null
  meetingStartIso: string | null
  status: TimeEntryProposalStatus
  blockReason: string | null
}

export type TimeEntryProposalPatch = {
  status: TimeEntryProposalStatus
  blockReason?: string | null
  myhoursProjectId?: string | null
  myhoursTaskId?: string | null
  myhoursLogId?: string | null
  confirmedByEmail?: string | null
  confirmedAt?: string | null
  updatedAt: string
}

export type EnsureProposalStructureResult =
  | { ok: true; projectId: string; taskId: string | null }
  | { ok: false; reason: string }

export type SkipDeps = {
  loadProposal: (proposalId: number) => Promise<TimeEntryProposal | null>
  updateProposal: (
    proposalId: number,
    patch: TimeEntryProposalPatch
  ) => Promise<void>
  now?: () => string
}

export type ConfirmDeps = SkipDeps & {
  listUsers: () => Promise<MyHoursUser[]>
  ensureStructure: (
    proposal: TimeEntryProposal
  ) => Promise<EnsureProposalStructureResult>
  listSameDayEntries: (
    memberEmail: string,
    entryDate: string
  ) => Promise<OverlapEntry[]>
  createTimeLog: (
    input: CreateMyHoursTimeLogInput
  ) => Promise<MyHoursTimeLog>
  /**
   * C-48: claim the row before the MyHours write (conditional update of
   * `confirmed_at` on a non-terminal row). Null: another confirm holds a live
   * claim. `takeover`: a stale claim was taken, so an earlier confirm may
   * have created the log.
   */
  claimProposal: (
    proposalId: number,
    actorEmail: string,
    nowIso: string,
    staleBeforeIso: string
  ) => Promise<{ takeover: boolean } | null>
  /** C-48: the id of this user's MyHours log on that day with this note, or null. */
  findExistingLog: (input: {
    userId: number
    date: string
    note: string
  }) => Promise<string | null>
}

/**
 * A claim older than this is stale and can be taken over (C-48). It is longer
 * than any Vercel function can run, so a live confirm is never taken over.
 */
export const CONFIRM_CLAIM_STALE_MS = 15 * 60 * 1000

export type ConfirmProposalResult = {
  status: string
  blockReason?: string
  myhoursLogId?: string
}

const TERMINAL_STATUSES = new Set<TimeEntryProposalStatus>([
  "confirmed",
  "skipped",
])

async function loadDecidableProposal(
  proposalId: number,
  deps: SkipDeps
): Promise<TimeEntryProposal> {
  const proposal = await deps.loadProposal(proposalId)
  if (!proposal) throw new Error(`time-entry proposal ${proposalId} not found`)
  if (TERMINAL_STATUSES.has(proposal.status)) {
    throw new Error(`time-entry proposal ${proposalId} already ${proposal.status}`)
  }
  return proposal
}

async function persistBlock(
  proposal: TimeEntryProposal,
  status: "blocked_overlap" | "blocked_structure",
  blockReason: string,
  deps: ConfirmDeps,
  structure?: { projectId: string; taskId: string | null }
): Promise<ConfirmProposalResult> {
  const updatedAt = (deps.now ?? (() => new Date().toISOString()))()
  await deps.updateProposal(proposal.id, {
    status,
    blockReason,
    // Releases the confirm claim: nothing was written to MyHours.
    confirmedByEmail: null,
    confirmedAt: null,
    ...(structure
      ? {
          myhoursProjectId: structure.projectId,
          myhoursTaskId: structure.taskId,
        }
      : {}),
    updatedAt,
  })
  return { status, blockReason }
}

export async function confirmTimeEntryProposal(
  proposalId: number,
  actorEmail: string,
  deps: ConfirmDeps
): Promise<ConfirmProposalResult> {
  const proposal = await loadDecidableProposal(proposalId, deps)
  const clock = deps.now ?? (() => new Date().toISOString())
  const claimedAt = clock()
  const claim = await deps.claimProposal(
    proposal.id,
    normaliseEmail(actorEmail),
    claimedAt,
    new Date(Date.parse(claimedAt) - CONFIRM_CLAIM_STALE_MS).toISOString()
  )
  if (!claim) {
    throw new Error(
      `time-entry proposal ${proposalId} is being confirmed; try again in a few minutes`
    )
  }
  // A taken-over claim may sit on a log an earlier confirm created: keep it.
  const state = { mayHaveWritten: claim.takeover }
  try {
    return await confirmClaimed(proposal, actorEmail, state, deps)
  } catch (error) {
    if (!state.mayHaveWritten) {
      await deps
        .updateProposal(proposal.id, {
          status: proposal.status,
          confirmedByEmail: null,
          confirmedAt: null,
          updatedAt: clock(),
        })
        .catch((releaseError) =>
          console.error(
            `time-entry proposal ${proposal.id}: claim release failed`,
            releaseError
          )
        )
    }
    throw error
  }
}

async function confirmClaimed(
  proposal: TimeEntryProposal,
  actorEmail: string,
  state: { mayHaveWritten: boolean },
  deps: ConfirmDeps
): Promise<ConfirmProposalResult> {
  const memberEmail = normaliseEmail(proposal.memberEmail)
  const users = await deps.listUsers()
  const user = users.find(
    (candidate) =>
      candidate.email != null &&
      normaliseEmail(candidate.email) === memberEmail
  )

  if (!user) {
    return persistBlock(
      proposal,
      "blocked_structure",
      `no MyHours user for ${proposal.memberEmail}`,
      deps
    )
  }

  if (state.mayHaveWritten) {
    const existing = await deps.findExistingLog({
      userId: user.id,
      date: proposal.entryDate,
      note: proposal.note,
    })
    if (existing) {
      const now = (deps.now ?? (() => new Date().toISOString()))()
      await deps.updateProposal(proposal.id, {
        status: "confirmed",
        blockReason: null,
        myhoursLogId: existing,
        confirmedByEmail: normaliseEmail(actorEmail),
        confirmedAt: now,
        updatedAt: now,
      })
      return { status: "confirmed", myhoursLogId: existing }
    }
    state.mayHaveWritten = false
  }

  const structure = await deps.ensureStructure(proposal)
  if (!structure.ok || structure.taskId == null) {
    const blockReason = !structure.ok
      ? structure.reason
      : proposal.mbaNumber
        ? `no MyHours task for ${proposal.mbaNumber}`
        : "no MyHours task for client"
    return persistBlock(
      proposal,
      "blocked_structure",
      blockReason,
      deps,
      structure.ok ? structure : undefined
    )
  }

  const sameDayEntries = await deps.listSameDayEntries(
    memberEmail,
    proposal.entryDate
  )
  const overlapProposal: OverlapProposal = {
    memberEmail,
    entryDate: proposal.entryDate,
    note: proposal.note,
    myhoursLogId: proposal.myhoursLogId,
    meetingStartIso: proposal.meetingStartIso,
    durationMinutes: proposal.durationMinutes,
  }
  const overlap = checkTimeEntryOverlap(overlapProposal, sameDayEntries)
  if (overlap.blocked) {
    return persistBlock(
      proposal,
      "blocked_overlap",
      overlap.reason,
      deps,
      structure
    )
  }

  const projectId = Number(structure.projectId)
  const taskId = Number(structure.taskId)
  if (!Number.isFinite(projectId) || !Number.isFinite(taskId)) {
    const blockReason = proposal.mbaNumber
      ? `no MyHours task for ${proposal.mbaNumber}`
      : "no MyHours task for client"
    return persistBlock(
      proposal,
      "blocked_structure",
      blockReason,
      deps,
      structure
    )
  }

  state.mayHaveWritten = true
  const created = await deps.createTimeLog({
    date: proposal.entryDate,
    duration: proposal.durationMinutes * 60,
    note: proposal.note,
    projectId,
    taskId,
    userId: user.id,
  })
  const myhoursLogId = String(created.id)
  const now = (deps.now ?? (() => new Date().toISOString()))()
  await deps.updateProposal(proposal.id, {
    status: "confirmed",
    blockReason: null,
    myhoursProjectId: structure.projectId,
    myhoursTaskId: structure.taskId,
    myhoursLogId,
    confirmedByEmail: normaliseEmail(actorEmail),
    confirmedAt: now,
    updatedAt: now,
  })

  return { status: "confirmed", myhoursLogId }
}

export async function skipTimeEntryProposal(
  proposalId: number,
  actorEmail: string,
  deps: SkipDeps
): Promise<{ status: "skipped" }> {
  const proposal = await loadDecidableProposal(proposalId, deps)
  const now = (deps.now ?? (() => new Date().toISOString()))()
  await deps.updateProposal(proposal.id, {
    status: "skipped",
    blockReason: null,
    confirmedByEmail: normaliseEmail(actorEmail),
    confirmedAt: now,
    updatedAt: now,
  })
  return { status: "skipped" }
}
