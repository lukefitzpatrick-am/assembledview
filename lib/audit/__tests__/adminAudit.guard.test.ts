/**
 * L4 guard: every write route records itself in admin_audit_log. Any route
 * file that exports POST, PUT, PATCH or DELETE must export it through
 * `withAdminAudit`, unless it is listed below with its reason. A new write
 * route fails this test until it is wrapped or listed.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "..", "..", "..")
const API = join(ROOT, "app", "api")

/** Whole areas: machine calls, or a log of their own. */
const EXEMPT_PREFIXES: Record<string, string> = {
  "app/api/cron/": "scheduled jobs, no person",
  "app/api/codex/": "Codex work items keep their own activity history",
  "app/api/view-as/": "View as client writes view_as_audit",
}

const EXEMPT_ROUTES: Record<string, string> = {
  "app/api/admin/view-as/route.ts": "writes view_as_audit and refuses without it",
  "app/api/chat-v2/route.ts": "AVA chat; AVA writes its own action log",
  "app/api/campaigns/setup/prefill/route.ts": "AVA reads a dropped brief into the unsaved Create screen, writes nothing (Luke: saved changes only)",
  "app/api/clients/[id]/details/route.ts": "AVA suggests client details for a person to tick, writes nothing; Save goes through the audited client PATCH",
  "app/api/ava/chats/[conversationId]/route.ts": "a person deletes their own saved AVA chat (owner only); chat history, not a record change",
  "app/api/ava/actions/confirm/route.ts": "AVA confirm card; each apply is recorded with its actor in ava_action_log",
  "app/api/csp-report/route.ts": "browser reports, no person",
  "app/api/vitals/route.ts": "browser metrics, no person",
  "app/api/pacing/page-opens/route.ts": "page open counter (Q161), not a change",
  "app/api/plans/drafts/route.ts": "unsaved working drafts (Luke: saved changes only)",
  "app/api/plans/presence/route.ts": "who-is-editing pings",
  "app/api/processPlan/route.ts": "parses an uploaded file, writes nothing",
  "app/api/mediaplans/draft-documents/route.ts": "renders a file, writes nothing",
  "app/api/mediaplans/[id]/aa-workbook/route.ts": "renders a file, writes nothing",
  "app/api/mediaplans/mba/[mba_number]/material-instructions/route.ts": "renders a file, writes nothing",
  "app/api/mediaplans/mba/[mba_number]/naming-workbook/carry/route.ts": "reads an uploaded naming workbook and renders the next one, writes nothing",
  "app/api/planning/export-deck/route.ts": "renders a file, writes nothing",
  "app/api/scopes-of-work/generate-pdf/route.ts": "renders a file, writes nothing",
  "app/api/finance/month-end/chase/draft/route.ts": "saves a chaser into the person's own Outlook Drafts, writes nothing in AV (Luke: saved changes only)",
  "app/api/scopes-of-work/draft/route.ts": "AVA drafts text for an unsaved card, writes nothing (Luke: saved changes only)",
  "app/api/finance/billing-revisions/preview/route.ts": "preview, writes nothing",
  "app/api/finance/true-up/preview/route.ts": "preview, writes nothing",
  "app/api/pacing/relabels/preview/route.ts": "preview, writes nothing",
  "app/api/finance/forecast/snapshots/variance/route.ts": "read by POST",
  "app/api/finance/forecast/variance/target-vs-actual/route.ts": "read by POST",
  "app/api/pacing/bulk/route.ts": "read by POST",
  "app/api/pacing/campaign/[mba]/route.ts": "read by POST",
  "app/api/pacing/conversions/route.ts": "read by POST",
}

const WRITE_METHOD = /^export\s+(?:async\s+function|const|let|function)\s+(POST|PUT|PATCH|DELETE)\b(.*)$/gm

function routeFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...routeFiles(full))
    else if (name === "route.ts") out.push(full)
  }
  return out
}

function unaudited(): string[] {
  const misses: string[] = []
  for (const file of routeFiles(API)) {
    const rel = relative(ROOT, file).split("\\").join("/")
    if (rel in EXEMPT_ROUTES || Object.keys(EXEMPT_PREFIXES).some((p) => rel.startsWith(p))) continue
    const src = readFileSync(file, "utf8")
    for (const match of src.matchAll(WRITE_METHOD)) {
      const [, method, rest] = match
      if (!/^\s*=\s*withAdminAudit\(/.test(rest ?? "")) misses.push(`${rel} ${method}`)
    }
  }
  return misses
}

describe("admin audit guard (L4)", () => {
  it("every write route is wrapped in withAdminAudit or listed with a reason", () => {
    expect(unaudited()).toEqual([])
  })

  it("the guard sees the admin routes (not vacuous)", () => {
    const wrapped = routeFiles(API).filter((f) => readFileSync(f, "utf8").includes("withAdminAudit("))
    expect(wrapped.length).toBeGreaterThanOrEqual(110)
  })

  it("every exemption still exists", () => {
    for (const rel of Object.keys(EXEMPT_ROUTES)) expect(() => statSync(join(ROOT, rel)), rel).not.toThrow()
  })
})
