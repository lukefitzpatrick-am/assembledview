import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

// UX2: numbers and dates never follow the browser's locale (a US browser showed
// US dates). Use lib/format (formatNumberAU, formatDateShort, formatMoney) or
// pass "en-AU".
const ROOTS = ["app", "components", "lib", "hooks"]
const BROWSER_LOCALE = /\.toLocale(?:Date|Time)?String\(\s*(?:\)|undefined\b|\[\s*\])/g

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__") continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* sourceFiles(path)
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) yield path
  }
}

test("UX2: no toLocaleString / toLocaleDateString without a locale", () => {
  const hits: string[] = []
  for (const root of ROOTS) {
    for (const file of sourceFiles(root)) {
      // Whole file, so a call split over lines is caught too.
      const text = readFileSync(file, "utf8")
      for (const m of text.matchAll(BROWSER_LOCALE)) {
        hits.push(`${file}:${text.slice(0, m.index).split("\n").length}`)
      }
    }
  }
  assert.deepEqual(hits, [])
})
