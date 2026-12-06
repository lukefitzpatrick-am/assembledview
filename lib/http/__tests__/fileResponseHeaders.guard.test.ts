/** L2: every file a route sends carries the file response headers (sandboxed, never sniffed). */
import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import test from "node:test"

import { FILE_RESPONSE_HEADERS } from "../contentDisposition"

const ROOT = join(import.meta.dirname, "..", "..", "..")

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

test("the headers sandbox the file and stop sniffing", () => {
  assert.match(FILE_RESPONSE_HEADERS["Content-Security-Policy"], /^sandbox; default-src 'none'/)
  assert.equal(FILE_RESPONSE_HEADERS["X-Content-Type-Options"], "nosniff")
})

test("every file response (a Content-Disposition header) also sends FILE_RESPONSE_HEADERS", () => {
  const missing = [...walk(join(ROOT, "app", "api")), ...walk(join(ROOT, "lib"))]
    .filter((f) => !f.endsWith(join("lib", "http", "contentDisposition.ts")))
    .filter((f) => {
      const s = readFileSync(f, "utf8")
      // a header key, not a client reading response.headers.get("Content-Disposition")
      const sends = s.includes("contentDisposition(") || /["']content-disposition["']\s*:/i.test(s)
      if (!sends) return false
      // per response: every Content-Disposition key has FILE_RESPONSE_HEADERS spread in the same object
      const keys = s.match(/["']content-disposition["']\s*:/gi)?.length ?? 0
      const spreads = s.match(/\.\.\.FILE_RESPONSE_HEADERS/g)?.length ?? 0
      return spreads === 0 || spreads < keys
    })
    .map((f) => relative(ROOT, f))
  assert.deepEqual(missing, [])
})
