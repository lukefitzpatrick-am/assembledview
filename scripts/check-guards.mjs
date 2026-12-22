/**
 * Every guard check in one step (gate audit, 22 Dec). Runs the checks four at a
 * time, prints one line when they all pass, and prints a failing check's own
 * output in full. Each check is still its own script and `npm run check:<name>`
 * still runs one alone; CI keeps naming them one by one.
 *
 * usage: node scripts/check-guards.mjs
 */
import { spawn } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

/** [name, node arguments]. Order is the old gate:main order. */
export const GUARDS = [
  ["egress-guards", ["scripts/check-egress-guards.mjs"]],
  ["client-server-only", ["scripts/check-client-server-only.mjs"]],
  ["drizzle-snapshot", ["scripts/check-drizzle-snapshot.mjs"]],
  ["hardcoded-urls", ["scripts/check-hardcoded-urls.mjs"]],
  ["api-tenant-classification", ["--import", "tsx", "scripts/generate-api-tenant-classification.ts", "--check"]],
  ["brain", ["scripts/check-brain.mjs"]],
  ["money-inline", ["scripts/check-money-inline.mjs"]],
  ["any-ratchet", ["scripts/check-any-ratchet.mjs"]],
  ["vague-errors", ["scripts/check-vague-errors.mjs"]],
  ["date-boundaries", ["scripts/check-date-boundaries.mjs"]],
  ["billing-line-id-equality", ["scripts/check-billing-line-id-equality.mjs"]],
  ["stacking-layers", ["scripts/check-stacking-layers.mjs"]],
  ["knip", ["scripts/check-knip.mjs"]],
]

/** Runs one `[name, node arguments]` step from the repo root, output buffered. */
export function runOne([name, args]) {
  return new Promise((resolve) => {
    const started = Date.now()
    const child = spawn(process.execPath, args, { cwd: ROOT, env: process.env })
    let out = ""
    child.stdout.on("data", (d) => (out += d))
    child.stderr.on("data", (d) => (out += d))
    child.on("close", (code, signal) => resolve({ name, ok: code === 0, code: code ?? signal, out, secs: (Date.now() - started) / 1000 }))
  })
}

/** Runs steps `limit` at a time; results come back in step order. */
export async function runAll(steps, limit) {
  const queue = [...steps]
  const results = []
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (queue.length) results.push(await runOne(queue.shift()))
    }),
  )
  return steps.map(([n]) => results.find((r) => r.name === n))
}

/** Prints each failure in full, then one summary line. Returns the exit code. */
export function report(label, results, secs) {
  const failed = results.filter((r) => !r.ok)
  for (const r of failed) {
    console.error(`\n--- ${r.name} failed (exit ${r.code}) ---\n${r.out.trimEnd()}\n`)
  }
  if (failed.length) {
    console.error(`${label}: ${failed.length} of ${results.length} failed: ${failed.map((r) => r.name).join(", ")} (${secs}s)`)
    return 1
  }
  console.log(`${label}: all ${results.length} passed (${secs}s)`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const started = Date.now()
  const results = await runAll(GUARDS, 4)
  process.exitCode = report("guards", results, Math.round((Date.now() - started) / 1000))
}
