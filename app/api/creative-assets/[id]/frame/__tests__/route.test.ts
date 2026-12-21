/**
 * C-310: the frame route takes no session, so it must refuse a missing, bad or
 * expired signature before it reads the asset row or the blob.
 */
import { NextRequest } from "next/server"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const { getById, getPrivateBlob } = vi.hoisted(() => ({
  getById: vi.fn(async (_id: number) => ({
    mba_number: "acme001",
    mime_type: "image/png",
    blob_url: "creative/acme001/a.png",
    blob_pathname: "creative/acme001/a.png",
  })),
  getPrivateBlob: vi.fn(async (_url: string) => ({
    statusCode: 200,
    stream: new Response("png").body,
    blob: { contentType: "image/png" },
  })),
}))

vi.mock("server-only", () => ({}))
vi.mock("@/lib/creative/xanoCreativeAssets", () => ({
  getById,
  XanoCreativeAssetError: class extends Error {},
}))
vi.mock("@/lib/creative/getPrivateBlob", () => ({ getPrivateBlob }))

import { GET } from "../route"
import { signFrameToken } from "@/lib/creative/liveMockup/frameSign"

const prev = process.env.CREATIVE_FRAME_SIGNING_SECRET

function call(id: string, query: string) {
  return GET(new NextRequest(`http://localhost/api/creative-assets/${id}/frame${query}`), {
    params: Promise.resolve({ id }),
  })
}

describe("GET /api/creative-assets/[id]/frame", () => {
  beforeAll(() => {
    process.env.CREATIVE_FRAME_SIGNING_SECRET = "test-secret-min-16-chars"
  })
  afterAll(() => {
    process.env.CREATIVE_FRAME_SIGNING_SECRET = prev
  })
  beforeEach(() => {
    getById.mockClear()
    getPrivateBlob.mockClear()
  })

  it("refuses a missing, bad, other-id or expired signature before any read", async () => {
    const now = Math.floor(Date.now() / 1000)
    const exp = now + 120
    const sig = signFrameToken(42, exp)!
    const expired = now - 10
    for (const [id, query] of [
      ["42", ""],
      ["42", `?exp=${exp}`],
      ["42", `?exp=${exp}&sig=${"ab".repeat(32)}`],
      ["43", `?exp=${exp}&sig=${sig}`],
      ["42", `?exp=${exp + 1}&sig=${sig}`],
      ["42", `?exp=${expired}&sig=${signFrameToken(42, expired)}`],
    ]) {
      const res = await call(id, query)
      expect(res.status).toBe(401)
    }
    expect(getById).not.toHaveBeenCalled()
    expect(getPrivateBlob).not.toHaveBeenCalled()
  })

  it("refuses everything when the signing secret is not set", async () => {
    const exp = Math.floor(Date.now() / 1000) + 120
    const sig = signFrameToken(42, exp)!
    delete process.env.CREATIVE_FRAME_SIGNING_SECRET
    try {
      expect((await call("42", `?exp=${exp}&sig=${sig}`)).status).toBe(401)
    } finally {
      process.env.CREATIVE_FRAME_SIGNING_SECRET = "test-secret-min-16-chars"
    }
    expect(getById).not.toHaveBeenCalled()
  })

  it("serves the frame for a valid signature", async () => {
    const exp = Math.floor(Date.now() / 1000) + 120
    const res = await call("42", `?exp=${exp}&sig=${signFrameToken(42, exp)}`)
    expect(res.status).toBe(200)
    expect(res.headers.get("Cache-Control")).toBe("private, no-store")
    expect(getById).toHaveBeenCalledWith(42)
  })

  it("refuses SVG and a row outside its campaign folder (SEC-A)", async () => {
    const exp = Math.floor(Date.now() / 1000) + 120
    const q = `?exp=${exp}&sig=${signFrameToken(42, exp)}`
    getById.mockResolvedValueOnce({
      mba_number: "acme001",
      mime_type: "image/svg+xml",
      blob_url: "creative/acme001/a.svg",
      blob_pathname: "creative/acme001/a.svg",
    })
    expect((await call("42", q)).status).toBe(404)
    getById.mockResolvedValueOnce({
      mba_number: "acme001",
      mime_type: "image/png",
      blob_url: "finance-periods/2026-10/x.png",
      blob_pathname: "finance-periods/2026-10/x.png",
    })
    expect((await call("42", q)).status).toBe(404)
    expect(getPrivateBlob).not.toHaveBeenCalled()
  })
})
