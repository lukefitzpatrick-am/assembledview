/** L11: the HTML5 preview counts inflated bytes per entry; a zip that lies about its sizes gets a 413, not a full inflate. */
import JSZip from "jszip"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ zip: Buffer.alloc(0) as Buffer }))

vi.mock("@/lib/auth0", () => ({ auth0: { getSession: vi.fn(async () => ({ user: { sub: "auth0|admin" } })) } }))
vi.mock("@/lib/auth/checkClientMbaAccess", () => ({ checkClientMbaAccess: vi.fn(async () => ({ ok: true })) }))
vi.mock("@/lib/creative/blobOwnership", () => ({ isCreativeBlobForMba: () => true }))
vi.mock("@/lib/creative/xanoCreativeAssets", () => ({
  getById: vi.fn(async () => ({ mba_number: "acme001", mime_type: "application/zip", blob_url: "creative/acme001/b.zip" })),
  XanoCreativeAssetError: class extends Error {},
}))
vi.mock("@/lib/creative/getPrivateBlob", () => ({
  getPrivateBlob: vi.fn(async () => ({ statusCode: 200, stream: new Response(new Uint8Array(state.zip)).body, blob: { size: state.zip.length } })),
}))

import { GET } from "../route"

function lieAboutSizes(buf: Buffer, size: number): Buffer {
  const out = Buffer.from(buf)
  for (let i = 0; i + 4 <= out.length; i++) {
    const sig = out.readUInt32LE(i)
    if (sig === 0x04034b50) out.writeUInt32LE(size, i + 22)
    if (sig === 0x02014b50) out.writeUInt32LE(size, i + 24)
  }
  return out
}

async function bundle(index: Uint8Array | string): Promise<Buffer> {
  const zip = new JSZip()
  zip.file("index.html", index)
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })
}

const call = () =>
  GET(new NextRequest("http://localhost/api/creative-assets/7/preview"), { params: Promise.resolve({ id: "7", path: undefined }) })

describe("GET /api/creative-assets/[id]/preview zip limits", () => {
  beforeEach(() => {
    state.zip = Buffer.alloc(0)
  })

  it("serves an entry within the cap", async () => {
    state.zip = await bundle("<html>ad</html>")
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.text()).toBe("<html>ad</html>")
  })

  it("refuses an entry that declares a tiny size but inflates past the cap", async () => {
    state.zip = lieAboutSizes(await bundle(new Uint8Array(12 * 1024 * 1024)), 10)
    const res = await call()
    expect(res.status).toBe(413)
  })
})
