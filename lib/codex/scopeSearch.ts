/**
 * Codex search over phase 3 items (switch codex_notes): note titles and their
 * current text, decisions (question, choice, reason) and thread messages
 * not removed. Every Codex user sees these (no private scope), so no
 * visibility rule applies. No index yet: ILIKE and full text over small
 * tables. Migration 0133 adds GIN indexes on these exact expressions.
 */
import "server-only"

import { sql, type SQL } from "drizzle-orm"

import { db, type Db } from "@/db"
import { executeRows } from "@/lib/codex/estimatedMinutesColumn"
import { codexSearchLikePattern, codexSearchSnippet, takeSearchGroup, type CodexSearchGroup, type CodexSearchScopeHit } from "@/lib/codex/search"

function buildScopeSearchSql(q: string, limit: number): SQL {
  const p = codexSearchLikePattern(q)
  const tsq = sql`plainto_tsquery('english'::regconfig, ${q})`
  const fts = (text: SQL) => sql`to_tsvector('english'::regconfig, ${text}) @@ ${tsq}`
  return sql`
    SELECT * FROM (
      SELECT 'note' AS kind, n.id, n.scope_kind, n.scope_ref, n.title, v.body AS text, n.updated_at AS at, (n.title ILIKE ${p}) AS title_hit
        FROM public.codex_notes n
        JOIN public.codex_note_versions v ON v.note_id = n.id AND v.version = n.current_version
       WHERE n.deleted_at IS NULL AND (n.title ILIKE ${p} OR v.body ILIKE ${p} OR ${fts(sql`v.title || ' ' || v.body`)})
      UNION ALL
      SELECT 'decision', d.id, d.scope_kind, d.scope_ref, d.question, d.choice || ' ' || coalesce(d.rationale, ''), d.created_at, (d.question ILIKE ${p})
        FROM public.codex_decisions d
       WHERE d.question ILIKE ${p} OR d.choice ILIKE ${p} OR coalesce(d.rationale, '') ILIKE ${p}
          OR ${fts(sql`d.question || ' ' || d.choice || ' ' || coalesce(d.rationale, '')`)}
      UNION ALL
      SELECT 'thread', m.id, m.scope_kind, m.scope_ref, coalesce(m.author_name, m.author_email), m.body, m.created_at, false
        FROM public.codex_thread_messages m
       WHERE m.deleted_at IS NULL AND (m.body ILIKE ${p} OR ${fts(sql`m.body`)})
    ) hits
    ORDER BY title_hit DESC, at DESC, id DESC
    LIMIT ${limit + 1}`
}

export async function searchScopeItems(q: string, limit: number, database: Db = db): Promise<CodexSearchGroup<CodexSearchScopeHit>> {
  const rows = executeRows(await database.execute(buildScopeSearchSql(q, limit)))
  return takeSearchGroup(
    rows.map((r) => ({
      kind: r.kind === "decision" ? "decision" : r.kind === "thread" ? "thread" : "note",
      id: Number(r.id),
      scope_kind: r.scope_kind === "mba" ? "mba" : "client",
      scope_ref: String(r.scope_ref),
      title: String(r.title ?? ""),
      snippet: codexSearchSnippet(r.text == null ? null : String(r.text), q),
      at: r.at instanceof Date ? r.at.toISOString() : r.at == null ? null : String(r.at),
    })),
    limit,
  )
}
