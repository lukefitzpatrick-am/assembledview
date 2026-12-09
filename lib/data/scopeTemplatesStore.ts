import "server-only"

import { desc, eq } from "drizzle-orm"

import { getDb, schema } from "@/db"
import {
  DEFAULT_SCOPE_TEMPLATES,
  parseScopeTemplate,
  SCOPE_TYPES,
  type ScopeTemplate,
  type ScopeType,
  type StoredScopeTemplate,
} from "@/lib/scopes/scopeTemplates"

/** Every type's current template: the newest saved row, else the built-in draft. */
export async function readScopeTemplates(): Promise<StoredScopeTemplate[]> {
  const rows = await getDb()
    .selectDistinctOn([schema.scopeTemplates.scopeType])
    .from(schema.scopeTemplates)
    .orderBy(schema.scopeTemplates.scopeType, desc(schema.scopeTemplates.id))
  const saved = new Map(rows.map((r) => [r.scopeType, r]))
  return SCOPE_TYPES.map(({ key }) => {
    const row = saved.get(key)
    // A stored body that no longer parses falls back to the draft rather than failing the page.
    const body = (row && parseScopeTemplate(row.body)) || DEFAULT_SCOPE_TEMPLATES[key]
    return {
      ...body,
      scope_type: key,
      approved: row?.approved ?? false,
      updated_at: row?.createdAt ?? null,
      updated_by: row?.createdBy ?? null,
    }
  })
}

/** Earlier saves of one type, newest first. */
export async function readScopeTemplateHistory(
  type: ScopeType,
): Promise<Array<{ id: number; approved: boolean; created_at: string; created_by: string | null }>> {
  return getDb()
    .select({
      id: schema.scopeTemplates.id,
      approved: schema.scopeTemplates.approved,
      created_at: schema.scopeTemplates.createdAt,
      created_by: schema.scopeTemplates.createdBy,
    })
    .from(schema.scopeTemplates)
    .where(eq(schema.scopeTemplates.scopeType, type))
    .orderBy(desc(schema.scopeTemplates.id))
    .limit(50)
}

/** Save a type's template as a new row (append only, Q218: any admin). */
export async function saveScopeTemplate(
  type: ScopeType,
  body: ScopeTemplate,
  approved: boolean,
  actorEmail: string | null,
): Promise<void> {
  await getDb().insert(schema.scopeTemplates).values({
    scopeType: type,
    body,
    approved,
    createdBy: actorEmail,
  })
}
