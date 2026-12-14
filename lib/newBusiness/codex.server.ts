/**
 * NB1: a Codex project of kind "pitch" for a new opportunity, with the
 * starter pitch tasks in its first section (Q365). Only when Codex projects
 * are on; a failure here never blocks the opportunity (it is reported and
 * can be made later from the opportunity page).
 */
import "server-only"

import { getDb } from "@/db"
import { createProject, createTasksInSection } from "@/lib/codex/projectsRepo"
import { isFeatureOn } from "@/lib/features/server"
import { PITCH_TASKS } from "@/lib/newBusiness/opportunity"
import { setOpportunityTeams } from "@/lib/newBusiness/store.server"

export async function codexPitchOn(): Promise<boolean> {
  return (await isFeatureOn("codex_v2")) && (await isFeatureOn("codex_projects"))
}

/** Returns an error message, or null when the project was made (or Codex is off). */
export async function startPitchProject(o: { id: number; name: string; clientId: number | null; ownerEmail: string; nda: boolean }, actor: string): Promise<string | null> {
  if (!(await codexPitchOn())) return null
  try {
    const made = await createProject(actor, {
      name: `Pitch: ${o.name}`.slice(0, 120),
      kind: "pitch",
      client_id: o.clientId,
      mba_number: null,
      owner_email: o.ownerEmail,
      is_private: o.nda,
      start_on: null,
      due_on: null,
      members: [...new Set([actor, o.ownerEmail])],
      sections: undefined,
    })
    if (!made.ok) return made.message
    await setOpportunityTeams(getDb(), o.id, { codexProjectId: made.project.id })
    const first = made.sections[0]
    if (first) {
      const t = await createTasksInSection(made.project.id, first.id, actor, PITCH_TASKS)
      if (!t.ok) return t.message
    }
    return null
  } catch (err) {
    console.error("[new business codex]", err)
    return err instanceof Error ? err.message : "Could not make the Codex project."
  }
}
