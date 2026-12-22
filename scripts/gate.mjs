/**
 * `npm run gate:main`: every CI check in one command, one line per step
 * (gate audit, 22 Dec). Same checks as before, fewer steps and less noise:
 *
 *   1. typecheck, lint, the 13 guards and the runner self-test side by side
 *      (four at a time; the self-test runs under plain `node --test`, so a
 *      runner that never starts still fails, I-433)
 *   2. the full test suite (`scripts/run-tests.mjs`)
 *   3. the production build
 *
 * A step that fails prints its own output in full and stops the gate, as the
 * old `&&` chain did. Judge the exit code.
 *
 * usage: node scripts/gate.mjs
 */
import { GUARDS, report, runAll } from "./check-guards.mjs"

const CHECKS = [
  ["typecheck", ["node_modules/typescript/bin/tsc", "--noEmit"]],
  ["lint", ["node_modules/next/dist/bin/next", "lint"]],
  ...GUARDS,
  ["runner self-test", ["--test", "scripts/__tests__/run-tests.test.mjs"]],
]
const TESTS = [["tests", ["scripts/run-tests.mjs"]]]
const BUILD = [["build", ["--max-old-space-size=4096", "node_modules/next/dist/bin/next", "build"]]]

async function phase(label, steps, limit) {
  const started = Date.now()
  const results = await runAll(steps, limit)
  const code = report(label, results, Math.round((Date.now() - started) / 1000))
  // The test runner's own count lines stay visible: they show how much ran.
  if (!code && label === "tests") for (const r of results) console.log(r.out.split("\n").filter((l) => l.startsWith("# run-tests")).join("\n"))
  return code
}

async function main() {
  const started = Date.now()
  const code =
    (await phase("checks (typecheck, lint, guards, runner self-test)", CHECKS, 4)) ||
    (await phase("tests", TESTS, 1)) ||
    (await phase("build", BUILD, 1))
  const mins = ((Date.now() - started) / 60000).toFixed(1)
  console.log(code ? `gate: FAILED (${mins} min)` : `gate: passed (${mins} min)`)
  return code
}

process.exitCode = await main()
