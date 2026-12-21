#!/usr/bin/env node
/**
 * Vague error ratchet (Q865). Counts, per file, in non-test .ts/.tsx under
 * app/, components/, lib/ and hooks/:
 *   - an API body or message that starts "Failed to" (`error: "Failed to ...`),
 *     the line that told Brad nothing on the Humanforce save;
 *   - the bare text "Unknown error";
 *   - an Error whose text is built from a bare status (`Error(\`... ${res.status}\`)`);
 *   - `new Error("Failed to ...")`, a toast `title: "Failed to ..."` and
 *     "Internal server error".
 * New messages use lib/http/apiErrorResponse.server.ts (server) and
 * lib/http/readApiError.ts (screen) instead. See docs/brain/CONVENTIONS.md
 * "Error messages".
 *
 * Baseline: scripts/vague-errors-baseline.json. A file fails when its count
 * rises or a new file appears. `--update` only lowers counts and drops files
 * at 0; raising one means editing the JSON by hand, in review.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const SCAN_DIRS = ["app", "components", "lib", "hooks"]
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "__tests__"])
export const PATTERNS = [
  /\b(?:error|message)\s*:\s*["'`]Failed to /g,
  /["'`]Unknown error["'`]/g,
  /Error\(\s*`[^`]*\$\{\s*[\w.]*\.status\s*\}[^`]*`\s*\)/g,
  /new Error\(\s*["'`]Failed to /g,
  /\btitle\s*:\s*["'`]Failed to /g,
  /["'`]Internal server error["'`]/gi,
]

export function countVague(text) {
  return PATTERNS.reduce((n, re) => n + (text.match(re)?.length ?? 0), 0)
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full)
  }
  return out
}

export function currentCounts(root) {
  const counts = {}
  for (const dir of SCAN_DIRS) {
    for (const file of walk(path.join(root, dir))) {
      const n = countVague(fs.readFileSync(file, "utf8"))
      if (n > 0) counts[path.relative(root, file).split(path.sep).join("/")] = n
    }
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)))
}

function main() {
  const root = process.cwd()
  const baselinePath = path.join(root, "scripts/vague-errors-baseline.json")
  const now = currentCounts(root)
  if (process.argv.includes("--reseed")) {
    fs.writeFileSync(baselinePath, `${JSON.stringify(now, null, 2)}\n`)
    console.log(`vague-errors: baseline written (${Object.keys(now).length} files)`)
    return
  }
  const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8"))
  const failures = Object.entries(now).filter(([file, n]) => n > (baseline[file] ?? 0))
  if (process.argv.includes("--update")) {
    const lowered = Object.fromEntries(
      Object.entries(baseline)
        .map(([file, n]) => [file, Math.min(n, now[file] ?? 0)])
        .filter(([, n]) => n > 0),
    )
    fs.writeFileSync(baselinePath, `${JSON.stringify(lowered, null, 2)}\n`)
  }
  if (failures.length) {
    console.error("vague-errors: new vague error text. Use apiErrorResponse (server) or readApiError (screen):")
    for (const [file, n] of failures) console.error(`  ${file}: ${n} (baseline ${baseline[file] ?? 0})`)
    process.exit(1)
  }
  const total = Object.values(now).reduce((a, b) => a + b, 0)
  console.log(`vague-errors: ok (${total} left in ${Object.keys(now).length} files)`)
}

if (import.meta.url === pathToFileURL(fileURLToPath(import.meta.url)).href && process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main()
}
