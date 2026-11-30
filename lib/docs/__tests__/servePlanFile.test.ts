/**
 * Stored plan files stream from the app's Blob store, only from their own
 * plans/<mba>/ folder (L8). The old Xano vault fetch is gone (no live rows).
 * Requires Node 22+ module mocks.
 */
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { Readable } from "node:stream"

import { mockModuleSkip, supportsMockModule } from "../../test/mockModuleHarness.js"

const skip = mockModuleSkip()

const getPrivateBlobMock = mock.fn(async (_urlOrPath: string) => ({
  statusCode: 200,
  stream: Readable.from([Buffer.from("blob-bytes")]),
  blob: { size: 10, contentType: "application/pdf" },
}))

if (supportsMockModule()) {
  await mock.module!("@/lib/creative/getPrivateBlob", {
    namedExports: {
      getPrivateBlob: getPrivateBlobMock,
    },
  })
}

const vercelBlobFile = {
  url: "https://abc.blob.vercel-storage.com/plans/glenda008/v6/mba_pdf/Glendale_MBA_v6.pdf",
  pathname: "plans/glenda008/v6/mba_pdf/Glendale_MBA_v6.pdf",
  name: "Glendale_MBA_v6.pdf",
  size: 10,
  mime: "application/pdf",
  uploadedAt: "2026-09-05T12:00:00.000Z",
  source: "vercel-blob",
}

const xanoVaultFile = {
  access: "public",
  path: "https://a2.xano.io/vault/mba.pdf",
  name: "Glendale_MBA_v6.pdf",
  type: "pdf",
  size: 10,
  mime: "application/pdf",
  meta: {},
}

test("servePlanFileAttachment — Vercel Blob url streams via getPrivateBlob", { skip }, async () => {
  getPrivateBlobMock.mock.resetCalls()
  getPrivateBlobMock.mock.mockImplementation(async () => ({
    statusCode: 200,
    stream: Readable.from([Buffer.from("blob-bytes")]),
    blob: { size: 10, contentType: "application/pdf" },
  }))

  const { servePlanFileAttachment } = await import("../servePlanFile.js")
  const res = await servePlanFileAttachment(vercelBlobFile, "glenda008")
  assert.equal(res.status, 200)
  assert.match(res.headers.get("Content-Disposition") ?? "", /Glendale_MBA_v6\.pdf/)
  assert.equal(getPrivateBlobMock.mock.calls.length, 1)
  assert.equal(
    getPrivateBlobMock.mock.calls[0]!.arguments[0],
    vercelBlobFile.pathname,
  )
})

test("L8: a file outside the plan's own folder, or any other host, is 404 and never fetched", { skip }, async () => {
  getPrivateBlobMock.mock.resetCalls()
  const originalFetch = globalThis.fetch
  const fetchMock = mock.fn(async () => new Response("x"))
  globalThis.fetch = fetchMock as unknown as typeof fetch
  try {
    const { servePlanFileAttachment } = await import("../servePlanFile.js")
    for (const file of [
      xanoVaultFile,
      { ...vercelBlobFile, pathname: "plans/other001/v1/mba_pdf/x.pdf" },
      { ...vercelBlobFile, pathname: "finance-periods/2026-10/sheet.xlsx" },
      { ...vercelBlobFile, pathname: "plans/glenda008/../other001/x.pdf" },
      { ...vercelBlobFile, pathname: "", url: "https://evil.example/plans/glenda008/v6/mba_pdf/x.pdf" },
    ]) {
      const res = await servePlanFileAttachment(file, "glenda008")
      assert.equal(res.status, 404)
    }
    // The wrong MBA for an otherwise valid file.
    assert.equal((await servePlanFileAttachment(vercelBlobFile, "other001")).status, 404)
    assert.equal(getPrivateBlobMock.mock.calls.length, 0)
    assert.equal(fetchMock.mock.calls.length, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("C-453: a stored name outside Latin-1 still downloads, with the full name in filename*", { skip }, async () => {
  getPrivateBlobMock.mock.mockImplementation(async () => ({
    statusCode: 200,
    stream: Readable.from([Buffer.from("blob-bytes")]),
    blob: { size: 10, contentType: "application/pdf" },
  }))
  const { servePlanFileAttachment } = await import("../servePlanFile.js")
  const res = await servePlanFileAttachment({ ...vercelBlobFile, name: "Café 東京.pdf" }, "glenda008")
  assert.equal(res.status, 200)
  assert.match(res.headers.get("Content-Disposition") ?? "", /filename\*=UTF-8''Caf%C3%A9%20%E6%9D%B1%E4%BA%AC\.pdf/)
})
