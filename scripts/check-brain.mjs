#!/usr/bin/env node
/**
 * Keeps docs/brain usable (repo audit, Pack C).
 *
 * Fails when:
 *   - a required-read page grows past its size limit (LIMITS below);
 *   - a KNOWN-ISSUES id appears twice across KNOWN-ISSUES.md and
 *     KNOWN-ISSUES-ARCHIVE.md, or an INVARIANTS id (I-n) or BLAST-RADIUS id
 *     (B-n) appears twice;
 *   - an INVARIANTS id has no full text in a module page's Invariant detail;
 *   - any brain page says "this commit" (name the commit);
 *   - a page names more repo paths that do not exist than its baseline
 *     (scripts/brain-paths-baseline.json). The baseline only goes down:
 *     --update lowers it and never raises a count (--seed wrote the first
 *     one). History pages (the
 *     archive, registers) are not path-checked: they name deleted files.
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const brain = path.join(root, "docs", "brain")
const baselinePath = path.join(root, "scripts", "brain-paths-baseline.json")

const KB = 1024
const LIMITS = {
  "MAP.md": 80 * KB,
  "INVARIANTS.md": 100 * KB,
  "BLAST-RADIUS.md": 130 * KB,
  "KNOWN-ISSUES.md": 260 * KB,
  "CONVENTIONS.md": 40 * KB,
  "AI-DIRECTIONS.md": 20 * KB,
}
const NO_PATH_CHECK = new Set(["KNOWN-ISSUES-ARCHIVE.md", "XANO-SEVERANCE-REGISTER.md"])

const rel = (f) => path.relative(brain, f).split(path.sep).join("/")
const read = (name) => fs.readFileSync(path.join(brain, name), "utf8")
const pages = [
  ...fs.readdirSync(brain).filter((f) => f.endsWith(".md")).map((f) => path.join(brain, f)),
  ...fs.readdirSync(path.join(brain, "modules")).filter((f) => f.endsWith(".md")).map((f) => path.join(brain, "modules", f)),
]
const errors = []

for (const [name, limit] of Object.entries(LIMITS)) {
  const size = fs.statSync(path.join(brain, name)).size
  if (size > limit) errors.push(`${name} is ${Math.round(size / KB)} KB, over its ${limit / KB} KB limit. Move detail to the module page.`)
}

function dupes(ids, what) {
  const seen = new Set()
  for (const id of ids) {
    if (seen.has(id)) errors.push(`${what} id ${id} is used twice.`)
    seen.add(id)
  }
}
const rowIds = (text) => [...text.matchAll(/^\| *\**([A-Z]+-\d+[a-z]?)\**\s*\|/gm)].map((m) => m[1])
dupes([...rowIds(read("KNOWN-ISSUES.md")), ...rowIds(read("KNOWN-ISSUES-ARCHIVE.md"))], "KNOWN-ISSUES")

const invariantIds = [...read("INVARIANTS.md").matchAll(/\[(I-\d+)\]$/gm)].map((m) => m[1])
dupes(invariantIds, "INVARIANTS")
dupes([...read("BLAST-RADIUS.md").matchAll(/\| (B-\d+) \|$/gm)].map((m) => m[1]), "BLAST-RADIUS")
const moduleText = pages.filter((p) => rel(p).startsWith("modules/")).map((p) => fs.readFileSync(p, "utf8")).join("\n")
for (const id of invariantIds) {
  if (!moduleText.includes(`- **${id}** `)) errors.push(`INVARIANTS ${id} has no full text in a module page's Invariant detail.`)
}

const PATH_RE = /`((?:app|lib|components|db|scripts|docs|hooks|contexts|sql|public|\.github|\.claude)\/[^`\s]+)`/g
const counts = {}
for (const page of pages) {
  const text = fs.readFileSync(page, "utf8")
  if (/this commit/.test(text)) errors.push(`${rel(page)} says "this commit": name the commit.`)
  if (NO_PATH_CHECK.has(rel(page))) continue
  let missing = 0
  for (const [, raw] of text.matchAll(PATH_RE)) {
    if (/[*<>{}]|\.\.\.|…/.test(raw)) continue
    const p = raw.replace(/[.,;:]+$/, "").split("::")[0].split("#")[0].replace(/:\d+(-\d+)?$/, "")
    if (!fs.existsSync(path.join(root, p))) missing++
  }
  if (missing) counts[rel(page)] = missing
}

// --seed writes today's counts as the first baseline (one time, in review).
if (process.argv.includes("--seed")) {
  fs.writeFileSync(baselinePath, `${JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 2)}\n`)
}
const baseline = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, "utf8")) : {}
for (const [page, n] of Object.entries(counts)) {
  if (n > (baseline[page] ?? 0)) errors.push(`${page} names ${n} paths that do not exist (baseline ${baseline[page] ?? 0}). Fix the path or drop it.`)
}

if (errors.length) {
  console.error(`check:brain failed:\n  ${errors.join("\n  ")}`)
  process.exit(1)
}
if (process.argv.includes("--update")) {
  const next = Object.fromEntries(Object.entries(counts).sort().map(([p, n]) => [p, Math.min(n, baseline[p] ?? n)]))
  fs.writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`)
  console.log("check:brain: baseline written.")
} else {
  console.log(`check:brain: ok (${invariantIds.length} invariants, missing paths ${Object.values(counts).reduce((a, b) => a + b, 0)} within baseline)`)
}
