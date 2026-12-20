/**
 * Static AuthZ regression: every app/api route.ts that exports
 * GET/POST/PATCH/PUT/DELETE must contain a recognised guard in the file
 * (or an explicit allowlist entry). New unguarded routes fail CI.
 */
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

import {
  HARNESS_GUARD_NAMES,
  detectExportedMethods,
  detectGuards,
  listRouteFiles,
} from "../tenantRouteInventory.js"

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")
const appApiRoot = path.join(repoRoot, "app", "api")

/**
 * Explicit exemptions — each entry is a visible decision.
 * Prefer fixing the route over adding here. Known defects marked KNOWN DEFECT
 * so they stay visible until closed (do not copy for new routes).
 */
export const API_ROUTE_GUARD_ALLOWLIST: {
  /** Path relative to repo root, posix. */
  file: string
  reason: string
}[] = [
  // --- public ---
  {
    file: "app/api/creative-assets/[id]/frame/route.ts",
    reason: "public: signed frame URL via verifyFrameToken (no Auth0 session)",
  },
  {
    file: "app/api/screen/[link]/feed/route.ts",
    reason:
      "public: signed wall screen device link via resolveScreenLink (wall screen D6); serves only the aggregate snapshot, no dollar amounts, no plan detail",
  },
  {
    file: "app/api/screen/[link]/creative/[n]/route.ts",
    reason:
      "public: signed wall screen device link via resolveScreenLink; serves only the preview image of the ad at that position in the newest snapshot",
  },
  {
    file: "app/api/csp-report/route.ts",
    reason: "public: browser CSP violation reports arrive with no session (B55, S27); rate limited, logs only, no tenant data",
  },

  // --- session-ref (middleware session only; not tenant MBA rows) ---
  {
    file: "app/api/me/route.ts",
    reason: "session-ref: returns caller identity/roles only",
  },
  {
    file: "app/api/vitals/route.ts",
    reason: "session-ref: any signed-in user posts a Core Web Vitals sample (H4); logs only, no tenant data, nothing returned",
  },

  // --- admin-only by path, session-only AuthZ (should be requireFinanceAdmin) ---
  {
    file: "app/api/finance/forecast/snapshots/route.ts",
    reason:
      "KNOWN DEFECT soft: /api/finance/* book-wide; auth0.getSession only — pending requireFinanceAdmin",
  },
  {
    file: "app/api/finance/forecast/snapshots/[id]/lines/route.ts",
    reason:
      "KNOWN DEFECT soft: /api/finance/* book-wide; auth0.getSession only — pending requireFinanceAdmin",
  },
  {
    file: "app/api/finance/forecast/snapshots/variance/route.ts",
    reason:
      "KNOWN DEFECT soft: /api/finance/* book-wide; auth0.getSession only — pending requireFinanceAdmin",
  },
  {
    file: "app/api/finance/forecast/targets/route.ts",
    reason:
      "KNOWN DEFECT soft: /api/finance/* book-wide; auth0.getSession only — pending requireFinanceAdmin",
  },
  {
    file: "app/api/finance/forecast/variance/target-vs-actual/route.ts",
    reason:
      "KNOWN DEFECT soft: /api/finance/* book-wide; auth0.getSession only — pending requireFinanceAdmin",
  },
]

function toPosix(p: string): string {
  return p.split(path.sep).join("/")
}

function fileHasRecognisedGuard(source: string): boolean {
  const { names } = detectGuards(source)
  return names.some((n) => HARNESS_GUARD_NAMES.has(n))
}

test("every app/api route handler file has a recognised AuthZ guard or allowlist entry", () => {
  const allow = new Map(
    API_ROUTE_GUARD_ALLOWLIST.map((e) => [e.file.replace(/\\/g, "/"), e.reason])
  )
  const files = listRouteFiles(appApiRoot)
  const failures: string[] = []
  const usedAllow = new Set<string>()

  for (const abs of files) {
    const rel = toPosix(path.relative(repoRoot, abs))
    const source = fs.readFileSync(abs, "utf8")
    const methods = detectExportedMethods(source)
    if (methods.length === 0) continue

    if (fileHasRecognisedGuard(source)) {
      continue
    }

    const reason = allow.get(rel)
    if (reason) {
      usedAllow.add(rel)
      continue
    }

    failures.push(
      `${rel} exports [${methods.join(", ")}] with no recognised guard ` +
        `(checkClientMbaAccess|requireRole|requireAdmin|requireFinanceAdmin|` +
        `requireCodexInternalAccess|requireProxyStaff|requirePacingAccess|` +
        `resolveClientMbaScope|assertCronSecret|createChannelLineItemsGetHandler|` +
        `getUserClientSlugs|getUserClientIdentifier|inline admin/client deny). ` +
        `Add a gate or an explicit allowlist entry in tenantRouteGuard.harness.test.ts.`
    )
  }

  // Stale allowlist entries must be removed when a real gate is added.
  for (const [file, reason] of allow) {
    if (usedAllow.has(file)) continue
    const abs = path.join(repoRoot, file)
    if (!fs.existsSync(abs)) {
      failures.push(`allowlist entry missing on disk: ${file} (${reason})`)
      continue
    }
    const source = fs.readFileSync(abs, "utf8")
    if (fileHasRecognisedGuard(source)) {
      failures.push(
        `allowlist entry obsolete (file now has a recognised guard): ${file}`
      )
    } else if (detectExportedMethods(source).length === 0) {
      failures.push(`allowlist entry has no exported handlers: ${file}`)
    } else {
      // Unused because… shouldn't happen if we only skip when guard present.
      // If file has no guard and is on allowlist, usedAllow should have it.
    }
  }

  assert.deepEqual(failures, [], failures.join("\n"))
})

test("allowlist entries are unique and have reasons", () => {
  const seen = new Set<string>()
  for (const e of API_ROUTE_GUARD_ALLOWLIST) {
    assert.ok(e.reason.trim().length > 8, `reason too short for ${e.file}`)
    assert.ok(!seen.has(e.file), `duplicate allowlist file ${e.file}`)
    seen.add(e.file)
  }
})

test("gateBillingRevisionRoute counts as a guard only because it calls requireFinanceAdmin", () => {
  const gate = fs.readFileSync(path.join(repoRoot, "lib/finance/revisions/routeGate.ts"), "utf8")
  const body = gate.slice(gate.indexOf("export async function gateBillingRevisionRoute"))
  assert.ok(body.length > 0, "gateBillingRevisionRoute not found")
  const finance = body.indexOf("requireFinanceAdmin(")
  assert.ok(finance > 0, "gateBillingRevisionRoute must call requireFinanceAdmin")
  // Nothing but the feature flag check may run before the finance admin check.
  const before = body.slice(0, finance)
  assert.equal(/getCurrentUser\(|isBillingRevisionsMigrationApplied\(/.test(before), false)
  assert.equal(HARNESS_GUARD_NAMES.has("gateBillingRevisionRoute"), true)
})

test("gateTrueUpRoute counts as a guard only because it calls requireFinanceAdmin first", () => {
  const gate = fs.readFileSync(path.join(repoRoot, "lib/finance/trueUp/routeGate.ts"), "utf8")
  const body = gate.slice(gate.indexOf("export async function gateTrueUpRoute"))
  assert.ok(body.length > 0, "gateTrueUpRoute not found")
  const finance = body.indexOf("requireFinanceAdmin(")
  assert.ok(finance > 0, "gateTrueUpRoute must call requireFinanceAdmin")
  const before = body.slice(0, finance)
  assert.equal(/trueUpActionsGate\(|getCurrentUser\(/.test(before), false)
  assert.equal(HARNESS_GUARD_NAMES.has("gateTrueUpRoute"), true)
})

test("a wrapped export is followed into the handler it names", async () => {
  const { detectGuardsForHandler } = await import("../tenantRouteInventory.js")
  const source = [
    "async function handlePOST(request) {",
    "  const auth = await requireAdmin(request)",
    "  return auth",
    "}",
    "export const POST = withAdminAudit(handlePOST)",
  ].join("\n")
  assert.equal(detectGuardsForHandler(source, "POST").mechanism, "requireRole")
})

test("only the wrapped handler counts, not a guarded helper passed beside it", async () => {
  const { detectGuardsForHandler } = await import("../tenantRouteInventory.js")
  const source = [
    "async function guarded(request) {",
    "  return requireAdmin(request)",
    "}",
    "async function handleGET() {",
    "  return new Response('open')",
    "}",
    "export const GET = wrap(handleGET, guarded)",
  ].join("\n")
  assert.equal(detectGuardsForHandler(source, "GET").mechanism, "none")
})
