/**
 * Clients never write billing (INVARIANTS). Every write handler in a billing
 * route file must call a staff gate itself, so a new billing route that only
 * checks the tenant fails here. Read handlers (GET) are not covered: clients
 * keep their own billing downloads. This is a text check that catches a
 * forgotten gate; the per-route 403 tests are the proof that a gate holds.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, sep } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = process.cwd()
const API = join(ROOT, "app", "api")

// Billing paths, plus routes elsewhere that reach billing writers (plan save, ingest accept, fee resnapshot).
const BILLING_PATH =
  /(^|\/)(billing[^/]*|prebill[^/]*|mba-line-approvals|send-to-accounts|true-up[^/]*|finance)(\/|$)|^plans\/save\/|^admin\/ingest\/|^admin\/fee-snapshots\//
const WRITE_HANDLER = /export\s+(?:async\s+)?(?:function|const|let)\s+(POST|PUT|PATCH|DELETE)\b/g
// `export { handler as POST }` hides the handler from the scan; refuse the form in billing routes.
const REEXPORTED_WRITE = /export\s*\{[^}]*\bas\s+(POST|PUT|PATCH|DELETE)\b/
const STAFF_GATE =
  /requireFinanceAdmin\(|requireAdmin\(|requireRole\([^,)]*,\s*\[\s*["']admin["']\s*\]\s*\)|gateBillingRevisionRoute\(|gateTrueUpRoute\(|assertCronSecret\(|roles\.includes\(["']admin["']\)/

/** Local helpers in the same file that open with a staff gate, e.g. `function adminGate(...)`. */
function localGateNames(src: string): string[] {
  const names: string[] = []
  for (const m of src.matchAll(/function\s+(\w+)\s*\(/g)) {
    const head = src.slice(m.index!, m.index! + 400)
    if (STAFF_GATE.test(head)) names.push(m[1]!)
  }
  return names
}

/**
 * `export const POST = withAdminAudit(handlePOST)` (L4): the body to check is
 * the local `handlePOST` function, up to the next top-level function or export.
 */
function wrappedHandlerBody(src: string, exportAt: number): string | null {
  const line = src.slice(exportAt, src.indexOf("\n", exportAt) === -1 ? undefined : src.indexOf("\n", exportAt))
  const wrapped = /=\s*withAdminAudit\((\w+)\)/.exec(line)
  if (!wrapped) return null
  const def = new RegExp(`^(?:async\\s+)?function\\s+${wrapped[1]}\\s*\\(`, "m").exec(src)
  if (!def) return ""
  const rest = src.slice(def.index + def[0].length)
  const next = /^(?:export\s|(?:async\s+)?function\s)/m.exec(rest)
  return src.slice(def.index, def.index + def[0].length + (next ? next.index : rest.length))
}

function routeFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__") out.push(...routeFiles(p))
    } else if (name === "route.ts") {
      out.push(p)
    }
  }
  return out
}

const billingWriteRoutes = routeFiles(API)
  .map((p) => ({ path: relative(API, p).split(sep).join("/"), src: readFileSync(p, "utf8") }))
  .filter((r) => BILLING_PATH.test(r.path) && !r.path.startsWith("cron/"))
  .filter((r) => [...r.src.matchAll(WRITE_HANDLER)].length > 0 || REEXPORTED_WRITE.test(r.src))

describe("clients never write billing", () => {
  it("finds the billing write routes", () => {
    const paths = billingWriteRoutes.map((r) => r.path)
    for (const expected of [
      "billing-overrides/replace_line/route.ts",
      "billing-overrides/reset_line/route.ts",
      "mba-line-approvals/route.ts",
      "finance/billing/approve/route.ts",
      "finance/send-to-accounts/route.ts",
      "finance/billing/above-plan-reason/route.ts",
      "mediaplans/versions/[id]/billing-schedule/route.ts",
      "plans/save/route.ts",
    ]) {
      expect(paths).toContain(expected)
    }
  })

  for (const route of billingWriteRoutes) {
    it(`${route.path} gates every write on staff`, () => {
      expect(REEXPORTED_WRITE.test(route.src), `re-exported write handler in ${route.path}`).toBe(false)
      const handlers = [...route.src.matchAll(WRITE_HANDLER)]
      for (let i = 0; i < handlers.length; i++) {
        const start = handlers[i]!.index!
        const end = i + 1 < handlers.length ? handlers[i + 1]!.index! : route.src.length
        const body = wrappedHandlerBody(route.src, start) ?? route.src.slice(start, end)
        const local = localGateNames(route.src).some((name) => body.includes(`${name}(`))
        expect(STAFF_GATE.test(body) || local, `${handlers[i]![1]} in ${route.path}`).toBe(true)
      }
    })
  }
})
