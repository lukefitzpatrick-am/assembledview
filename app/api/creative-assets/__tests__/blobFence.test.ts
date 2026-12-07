/**
 * SEC-A: a creative row may only name a file in its own campaign folder, and a
 * user-supplied file never renders as a page on the app's origin.
 */
import { NextRequest, NextResponse } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const HOST = "https://abc123.private.blob.vercel-storage.com"
const OWN = "creative/acme001/banner-x1.png"

const m = vi.hoisted(() => ({
  user: { sub: "auth0|c", email: "c@client.test", "https://assembledview.com/roles": ["client"] } as Record<string, unknown>,
  access: true,
  row: null as Record<string, unknown> | null,
  createIdempotent: vi.fn(async (v: Record<string, unknown>) => ({ id: 9, ...v })),
  getPrivateBlob: vi.fn(async (_u: string) => ({
    statusCode: 200,
    stream: new Response("x").body,
    blob: { contentType: "image/png", size: 1 },
  })),
  del: vi.fn(async (_u: string) => undefined),
  remove: vi.fn(async (_id: number) => undefined),
}))

vi.mock("@/lib/auth0", () => ({
  auth0: { getSession: vi.fn(async () => ({ user: m.user })) },
}))
vi.mock("@/lib/auth/checkClientMbaAccess", () => ({
  checkClientMbaAccess: vi.fn(async () =>
    m.access ? { ok: true, isClient: true } : { ok: false, response: NextResponse.json({ error: "forbidden" }, { status: 403 }) },
  ),
}))
vi.mock("@/lib/creative/xanoCreativeAssets", () => ({
  createIdempotent: m.createIdempotent,
  listByMba: vi.fn(async () => []),
  getById: vi.fn(async () => m.row),
  remove: m.remove,
  update: vi.fn(),
  XanoCreativeAssetError: class extends Error {
    status = 500
  },
}))
vi.mock("@/lib/creative/getPrivateBlob", () => ({ getPrivateBlob: m.getPrivateBlob }))
vi.mock("@vercel/blob", () => ({ del: m.del }))
vi.mock("@vercel/blob/client", () => ({
  handleUpload: vi.fn(
    async (o: { body: { pathname: string; payload: string }; onBeforeGenerateToken: (p: string, c: string) => Promise<unknown> }) => {
      await o.onBeforeGenerateToken(o.body.pathname, o.body.payload)
      return { type: "blob.generate-client-token", clientToken: "t" }
    },
  ),
}))

import { POST } from "../route"
import { POST as upload } from "../upload/route"
import { GET as download } from "../[id]/download/route"
import { DELETE } from "../[id]/route"

const CLIENT = { sub: "auth0|c", email: "c@client.test", "https://assembledview.com/roles": ["client"] }
const ADMIN = { sub: "auth0|a", email: "a@staff.test", "https://assembledview.com/roles": ["admin"] }
const NOROLE = { sub: "auth0|n", email: "n@x.test" }

function body(over: Record<string, unknown> = {}) {
  return {
    mba_number: "acme001",
    media_plan_master_id: 1,
    line_item_id: "",
    source_table: "",
    asset_name: "banner",
    original_filename: "banner.png",
    mime_type: "image/png",
    file_size_bytes: 1,
    width_px: 0,
    height_px: 0,
    duration_seconds: 0,
    blob_url: `${HOST}/${OWN}`,
    blob_pathname: OWN,
    status: "active",
    ...over,
  }
}

function post(b: unknown) {
  return POST(
    new NextRequest("http://localhost/api/creative-assets", {
      method: "POST",
      body: JSON.stringify(b),
      headers: { "content-type": "application/json" },
    }),
  )
}

function row(over: Record<string, unknown> = {}) {
  return { id: 9, mba_number: "acme001", original_filename: "banner.png", mime_type: "image/png", blob_url: `${HOST}/${OWN}`, blob_pathname: OWN, ...over }
}

function get(id = "9", query = "") {
  return download(new NextRequest(`http://localhost/api/creative-assets/${id}/download${query}`), {
    params: Promise.resolve({ id }),
  })
}

describe("SEC-A creative blob fence", () => {
  beforeEach(() => {
    m.user = CLIENT
    m.access = true
    m.row = row()
    m.createIdempotent.mockClear()
    m.getPrivateBlob.mockClear()
    m.del.mockClear()
    m.remove.mockClear()
  })

  it("registers a file in the caller's own campaign folder", async () => {
    const res = await post(body())
    expect(res.status).toBe(201)
    expect(m.createIdempotent).toHaveBeenCalledTimes(1)
  })

  it("refuses to register a file outside the campaign folder, for every role", async () => {
    for (const user of [CLIENT, ADMIN]) {
      m.user = user
      for (const over of [
        { blob_pathname: "finance-periods/2026-10/sheet.xlsx", blob_url: "finance-periods/2026-10/sheet.xlsx" },
        { blob_url: `${HOST}/creative/other001/x.png` },
        { blob_pathname: "creative/acme001/../other001/x.png", blob_url: "creative/acme001/../other001/x.png" },
        { blob_url: "https://evil.example/creative/acme001/banner-x1.png" },
      ]) {
        const res = await post(body(over))
        expect(res.status).toBe(400)
      }
    }
    expect(m.createIdempotent).not.toHaveBeenCalled()
  })

  it("never reads a row's blob when the row points outside its folder", async () => {
    m.row = row({ blob_url: "finance-periods/2026-10/sheet.xlsx", blob_pathname: "finance-periods/2026-10/sheet.xlsx" })
    for (const user of [CLIENT, ADMIN]) {
      m.user = user
      expect((await get()).status).toBe(404)
    }
    expect(m.getPrivateBlob).not.toHaveBeenCalled()
  })

  it("serves SVG, HTML and anything on ?inline=1 as an attachment that cannot run", async () => {
    for (const [mime, query] of [
      ["image/svg+xml", ""],
      ["text/html", ""],
      ["text/html", "?inline=1"],
      ["application/pdf", "?inline=1"],
    ] as const) {
      m.row = row({ mime_type: mime })
      const res = await get("9", query)
      expect(res.status).toBe(200)
      expect(res.headers.get("content-disposition")).toMatch(/^attachment;/)
      expect(res.headers.get("x-content-type-options")).toBe("nosniff")
      expect(res.headers.get("content-security-policy")).toContain("sandbox")
    }
  })

  it("still previews raster images and video inline for staff and clients", async () => {
    m.row = row({ mime_type: "image/png" })
    const res = await get()
    expect(res.headers.get("content-disposition")).toMatch(/^inline;/)
    expect(res.headers.get("content-type")).toBe("image/png")
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it("lets only admin delete, and never deletes a blob outside the folder", async () => {
    const del = (id = "9") =>
      DELETE(new NextRequest(`http://localhost/api/creative-assets/${id}`, { method: "DELETE" }), {
        params: Promise.resolve({ id }),
      })

    m.user = NOROLE
    expect((await del()).status).toBe(403)
    m.user = CLIENT
    expect((await del()).status).toBe(403)
    expect(m.del).not.toHaveBeenCalled()

    m.user = ADMIN
    m.row = row({ blob_url: "finance-periods/2026-10/sheet.xlsx", blob_pathname: "finance-periods/2026-10/sheet.xlsx" })
    expect((await del()).status).toBe(200)
    expect(m.del).not.toHaveBeenCalled()
    expect(m.remove).toHaveBeenCalledTimes(1)

    m.row = row()
    expect((await del()).status).toBe(200)
    expect(m.del).toHaveBeenCalledWith(`${HOST}/${OWN}`)
  })

  it("issues upload tokens only for a file inside the campaign folder", async () => {
    const ask = (pathname: string) =>
      upload(
        new NextRequest("http://localhost/api/creative-assets/upload", {
          method: "POST",
          body: JSON.stringify({ pathname, payload: JSON.stringify({ mba_number: "acme001" }) }),
          headers: { "content-type": "application/json" },
        }),
      )
    expect((await ask("creative/acme001/banner.png")).status).toBe(200)
    for (const pathname of ["creative/acme001/../other001/x.png", "creative/acme001/%2e%2e/other001/x.png", "creative/other001/x.png"]) {
      expect((await ask(pathname)).status, pathname).toBe(400)
    }
  })
})
