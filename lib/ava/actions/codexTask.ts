/**
 * AVA's one Codex task writer (C-200 named server writer, R4 and roadmap
 * 2.3): a task AVA proposed, created through Codex's `createTask` only after
 * the person confirmed it, with the checks the Tasks create route makes
 * (field rules, client exists, assignee alias rule, assigned-by). Source
 * `ava`; the creator is the session's email, never a value from the proposal.
 */
import "server-only"

import { resolveAssigneeForWrite } from "@/lib/codex/assigneeWrite"
import { codexClientExists } from "@/lib/codex/clientExists"
import { createTask } from "@/lib/codex/repo"
import { validateTaskInput } from "@/lib/codex/types"
import { isFeatureOn } from "@/lib/features/server"

import type { CodexTaskProposal } from "./types"

export type CodexTaskResult = { ok: true; id: number } | { ok: false; error: string }

export async function createTaskFromAvaProposal(p: CodexTaskProposal, actorEmail: string): Promise<CodexTaskResult> {
  const issue = validateTaskInput({ title: p.title, due_date: p.dueOn, assignee_email: p.assigneeEmail })
  if (issue) return { ok: false, error: issue.message }
  if (!(await codexClientExists(p.clientId))) return { ok: false, error: "That client no longer exists." }
  const assignee = await resolveAssigneeForWrite(p.assigneeEmail, null)
  if (!assignee.ok) return { ok: false, error: assignee.body.message }
  const task = await createTask(
    {
      title: p.title.trim(),
      clientId: p.clientId,
      mbaNumber: p.mbaNumber,
      dueDate: p.dueOn,
      assigneeEmail: assignee.email,
      assigneeName: assignee.name ?? null,
      source: "ava",
      createdByEmail: actorEmail,
      trackAssignedBy: await isFeatureOn("codex_projects"),
    },
    actorEmail,
  )
  return { ok: true, id: Number(task.id) }
}
