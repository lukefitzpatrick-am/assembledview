/**
 * C-441: middleware must run for every API route and page, and skip only real
 * static assets. Compiled with Next's own matcher compiler so the test sees
 * exactly what the edge runtime matches.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { createRequire } from "node:module"

// Not in Next's public types; it is the function the build uses to compile `config.matcher`.
const { getMiddlewareMatchers } = createRequire(import.meta.url)("next/dist/build/analysis/get-page-static-info") as {
  getMiddlewareMatchers: (matcher: string[], config: object) => { regexp: string }[]
}

const src = readFileSync(join(process.cwd(), "middleware.ts"), "utf8")
const literal = src.match(/matcher:\s*\[[^']*('\/[^']+')/)?.[1]
const matcher = new Function(`return ${literal}`)() as string
const re = new RegExp(getMiddlewareMatchers([matcher], {})[0]!.regexp)

describe("middleware matcher (C-441)", () => {
  it("runs for API routes and pages, whatever the last segment looks like", () => {
    for (const path of [
      "/",
      "/dashboard/acme",
      "/api/creative-assets/9/download",
      "/api/clients/x.png",
      "/api/x.js",
      "/api/a/b.css",
      "/x.png/secret",
    ]) {
      expect(re.test(path), path).toBe(true)
    }
  })

  it("skips static assets", () => {
    for (const path of [
      "/_next/static/chunks/a.js",
      "/_next/image",
      "/favicon.ico",
      "/robots.txt",
      "/sitemap.xml",
      "/placeholder.svg",
      "/brand/logo.png",
      "/mockups/a.webp",
      "/static/x",
      "/assets/y",
    ]) {
      expect(re.test(path), path).toBe(false)
    }
  })
})
