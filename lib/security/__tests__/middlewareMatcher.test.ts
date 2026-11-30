/**
 * C-441: middleware must run for every API route and plain page, and skip
 * static assets. A page path ending in a static extension runs too (C-451):
 * only the public/ folders and root files skip.
 * Compiled with Next's own matcher compiler so the test sees exactly what the
 * edge runtime matches.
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

describe("middleware matcher (C-441, C-451)", () => {
  it("runs for every API route, whatever the last segment looks like, and for plain pages", () => {
    for (const path of [
      "/",
      "/dashboard/acme",
      "/api/creative-assets/9/download",
      "/api/clients/x.png",
      "/api/x.js",
      "/api/a/b.css",
      "/x.png/secret",
      "/dashboard/acme.png",
      "/publishers/p.svg",
      "/tasks/1.js",
      "/tasks/projects/a.css",
      "/scopes-of-work/x.woff2",
      "/client/acme/logo.webp",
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
      "/placeholder-logo.png",
      "/icon.svg",
      "/apple-icon.png",
      "/brand/signin/signin-arch-1.jpg",
      "/brand/logo.png",
      "/mockups/a.webp",
      "/static/x",
      "/assets/y",
    ]) {
      expect(re.test(path), path).toBe(false)
    }
  })
})
