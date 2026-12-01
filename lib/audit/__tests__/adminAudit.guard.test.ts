/**
 * L4 guard: every admin write route records itself in admin_audit_log.
 * A route file that gates on admin (or finance admin) and exports a write
 * handler must export it through `withAdminAudit`. The exemptions write
 * nothing a person saved (presence pings, unsaved drafts, file renders) or
 * keep their own log (Codex, crons).
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(__dirname, "..", "..", "..")
const API = join(ROOT, "app", "api")

const EXEMPT_PREFIXES = ["app/api/cron/", "app/api/codex/"]
const EXEMPT_ROUTES = new Set([
  "app/api/plans/drafts/route.ts", // unsaved working drafts (Luke: saved changes only)
  "app/api/plans/presence/route.ts", // who-is-editing pings
  "app/api/mediaplans/draft-documents/route.ts", // renders a file, writes nothing
  "app/api/planning/export-deck/route.ts", // renders a file, writes nothing
  "app/api/scopes-of-work/generate-pdf/route.ts", // renders a file, writes nothing
])

const ADMIN_GATE =
  /requireFinanceAdmin|requireAdmin\w*|requireRole\([^)]*\[\s*"admin"\s*\]\s*\)|\bisAdmin\w*|hasRole\([^)]*\[\s*"admin"\s*\]\s*\)/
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
    if (EXEMPT_ROUTES.has(rel) || EXEMPT_PREFIXES.some((p) => rel.startsWith(p))) continue
    const src = readFileSync(file, "utf8")
    if (!ADMIN_GATE.test(src)) continue
    for (const match of src.matchAll(WRITE_METHOD)) {
      const [, method, rest] = match
      if (!/^\s*=\s*withAdminAudit\(/.test(rest ?? "")) misses.push(`${rel} ${method}`)
    }
  }
  return misses
}

describe("admin audit guard (L4)", () => {
  it("every admin write route is wrapped in withAdminAudit", () => {
    expect(unaudited()).toEqual([])
  })

  it("the guard sees the admin routes (not vacuous)", () => {
    const wrapped = routeFiles(API).filter((f) => readFileSync(f, "utf8").includes("withAdminAudit("))
    expect(wrapped.length).toBeGreaterThanOrEqual(90)
  })

  it("every exemption still exists", () => {
    for (const rel of EXEMPT_ROUTES) expect(() => statSync(join(ROOT, rel)), rel).not.toThrow()
  })
})
