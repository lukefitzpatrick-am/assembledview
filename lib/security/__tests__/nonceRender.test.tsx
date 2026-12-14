/**
 * B55fix (R4): the page nonce middleware puts on the request reaches the one
 * inline script the app adds (next-themes), through ServerAuthScope,
 * ClientRoot and AuthProvider. Rendered on the server, as Next does.
 */
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

let requestHeaders = new Headers()
let session: { user: Record<string, unknown> } | null = null

vi.mock("next/headers", () => ({ headers: async () => requestHeaders }))
vi.mock("@/lib/auth0", () => ({ auth0: { getSession: vi.fn(async () => session) } }))
vi.mock("@/lib/webReport/visibility", () => ({ publishedWebSearchSlugs: vi.fn(async () => []) }))
vi.mock("@/lib/features/server", () => ({
  isFeatureOn: vi.fn(async () => false),
  readClientFeatureSnapshot: vi.fn(async () => null),
}))
// The shell is not under test: it renders its children only.
vi.mock("@/components/ClientLayout", () => ({ ClientLayout: ({ children }: { children: React.ReactNode }) => <>{children}</> }))

import ServerAuthScope from "@/components/ServerAuthScope"

async function renderLayout(): Promise<string> {
  return renderToString(await ServerAuthScope({ children: <main>page</main> }))
}

const themeScripts = (html: string) => html.match(/<script[^>]*>/g) ?? []

afterEach(() => {
  requestHeaders = new Headers()
  session = null
  vi.unstubAllEnvs()
})

describe("the theme script's nonce", () => {
  it("carries the nonce from the report-only policy on the request", async () => {
    requestHeaders = new Headers({ "content-security-policy-report-only": "script-src 'self' 'nonce-Tm9uY2U=' 'strict-dynamic'" })
    const html = await renderLayout()
    expect(html).toContain("<main>page</main>")
    expect(themeScripts(html)).toEqual(['<script nonce="Tm9uY2U=">'])
  })

  it("carries the nonce from the enforced policy too", async () => {
    requestHeaders = new Headers({ "content-security-policy": "script-src 'self' 'nonce-ZW5m' 'strict-dynamic'" })
    expect(themeScripts(await renderLayout())).toEqual(['<script nonce="ZW5m">'])
  })

  it("has none when the request has no policy (security_headers off)", async () => {
    expect(themeScripts(await renderLayout())).toEqual(["<script>"])
  })
})

describe("Google Tag Manager", () => {
  const policy = { "content-security-policy": "script-src 'self' 'nonce-ZW5m' 'strict-dynamic'" }

  it("an admin on production gets the container, carrying the page nonce", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    session = { user: { sub: "auth0|a", "https://assembledview.com/roles": ["admin"] } }
    requestHeaders = new Headers(policy)
    const html = await renderLayout()
    expect(html).toContain("gtm.js?id=GTM-MXWKBM78")
    expect(html).toContain("'gtm.start'")
    expect(themeScripts(html).every((tag: string) => tag.includes('nonce="ZW5m"'))).toBe(true)
  })

  it("a client on production does not", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    session = { user: { sub: "auth0|c", "https://assembledview.com/roles": ["client"] } }
    requestHeaders = new Headers(policy)
    expect(await renderLayout()).not.toContain("googletagmanager")
  })
})
