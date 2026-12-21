/**
 * Onboarding form answers (SQL 0190): the only reader and writer of
 * client_onboarding_forms. Admin routes call it; it does no auth itself.
 * Before 0190 reads are empty and writes are 503.
 */
import "server-only"

import { eq, sql } from "drizzle-orm"

import { getDb } from "@/db"
import { clientOnboardingForms, clients } from "@/db/schema"
import { isMarkerApplied } from "@/lib/db/markers"

import { cleanFormExtra, FORM_EXTRA_LABEL, isFormExtraKey, parseFormAnswers, type FormAnswers } from "./formFields"

type Fail = { ok: false; status: number; error: string; fieldErrors?: Record<string, string> }
const fail = (status: number, error: string, fieldErrors?: Record<string, string>): Fail => ({ ok: false, status, error, ...(fieldErrors ? { fieldErrors } : {}) })

const FORMS_MARKER = "0190_client_onboarding_forms"

/** The saved client information form answers. Empty before 0190 or with none saved. */
export async function readFormAnswers(clientId: number): Promise<FormAnswers> {
  if (!(await isMarkerApplied(FORMS_MARKER))) return {}
  const [r] = await getDb().select({ answers: clientOnboardingForms.answers }).from(clientOnboardingForms).where(eq(clientOnboardingForms.clientId, clientId)).limit(1)
  return parseFormAnswers(r?.answers)
}

/** A person saves ticked form answers. Merges into what is saved; an empty value clears that answer. */
export async function saveFormAnswers(input: { clientId: number; answers: Record<string, unknown>; actor: string }): Promise<{ ok: true; answers: FormAnswers } | Fail> {
  if (!(await isMarkerApplied(FORMS_MARKER))) return fail(503, "Form answers need the 0190 database update first. Nothing was saved.")
  // shortcut: read, merge, write is not one transaction; two admins saving the same client at once can lose one save. Admin-only, rare.
  const next: FormAnswers = await readFormAnswers(input.clientId)
  for (const [k, v] of Object.entries(input.answers)) {
    if (!isFormExtraKey(k)) return fail(400, "AV does not keep one of these answers. Refresh the page. Nothing was saved.")
    if (v === null || (typeof v === "string" && !v.trim())) {
      delete next[k]
      continue
    }
    const clean = typeof v === "string" ? cleanFormExtra(k, v) : null
    if (!clean) return fail(400, `${FORM_EXTRA_LABEL[k]}: check this answer. Nothing was saved.`, { [k]: "Check this answer." })
    next[k] = clean
  }
  const db = getDb()
  const [client] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, input.clientId)).limit(1)
  if (!client) return fail(404, "This client no longer exists. Refresh the page. Nothing was saved.")
  await db
    .insert(clientOnboardingForms)
    .values({ clientId: input.clientId, answers: next, updatedBy: input.actor })
    .onConflictDoUpdate({ target: clientOnboardingForms.clientId, set: { answers: next, updatedBy: input.actor, updatedAt: sql`now()` } })
  return { ok: true, answers: next }
}
