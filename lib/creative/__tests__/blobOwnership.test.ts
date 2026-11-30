import { afterEach, describe, expect, it, vi } from "vitest"

import {
  creativePathPrefix,
  isCreativeBlobForMba,
  isInlineSafeCreativeMime,
} from "@/lib/creative/blobOwnership"

const HOST = "https://abc123.private.blob.vercel-storage.com"

describe("creative blob ownership", () => {
  it("accepts what the upload route issues for that campaign", () => {
    const pathname = "creative/acme001/Founders Lunch (2)-9c1CX8.mp4"
    expect(creativePathPrefix("acme001")).toBe("creative/acme001/")
    expect(
      isCreativeBlobForMba(
        { blob_pathname: pathname, blob_url: `${HOST}/creative/acme001/Founders%20Lunch%20%282%29-9c1CX8.mp4` },
        "acme001",
      ),
    ).toBe(true)
    expect(isCreativeBlobForMba({ blob_pathname: pathname, blob_url: pathname }, "acme001")).toBe(true)
  })

  it("refuses a file outside the campaign's own folder", () => {
    for (const blob_pathname of [
      "finance-periods/2026-10/finance-sheet-v1.xlsx",
      "creative/other001/a.png",
      "creative/acme0010/a.png",
      "creative/acme001",
      "creative/acme001/../other001/a.png",
      "creative/acme001/%2e%2e/%2E%2E/finance/a.xlsx",
      "creative/acme001/./a.png",
      "creative/acme001\\..\\x.png",
      "",
    ]) {
      expect(isCreativeBlobForMba({ blob_pathname, blob_url: blob_pathname }, "acme001")).toBe(false)
    }
  })

  it("refuses a URL that does not match the pathname or is not a Blob store", () => {
    const blob_pathname = "creative/acme001/a.png"
    for (const blob_url of [
      `${HOST}/finance-periods/2026-10/finance-sheet-v1.xlsx`,
      `${HOST}/creative/acme001/b.png`,
      `${HOST}/creative/acme001/%2e%2e/%2e%2e/finance/x.xlsx`,
      "https://evil.example/creative/acme001/a.png",
      "https://abc123.private.blob.vercel-storage.com.evil.example/creative/acme001/a.png",
      "http://abc123.private.blob.vercel-storage.com/creative/acme001/a.png",
      "https://user:pw@abc123.private.blob.vercel-storage.com/creative/acme001/a.png",
      "https://abc123.private.blob.vercel-storage.com:8443/creative/acme001/a.png",
      "creative/acme001/b.png",
    ]) {
      expect(isCreativeBlobForMba({ blob_pathname, blob_url }, "acme001")).toBe(false)
    }
  })

  describe("with the app's store token set", () => {
    afterEach(() => vi.unstubAllEnvs())

    it("accepts only the app's own store host", () => {
      vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_ABC123_secret")
      const blob_pathname = "creative/acme001/a.png"
      expect(isCreativeBlobForMba({ blob_pathname, blob_url: `${HOST}/${blob_pathname}` }, "acme001")).toBe(true)
      expect(isCreativeBlobForMba({ blob_pathname, blob_url: blob_pathname }, "acme001")).toBe(true)
      for (const blob_url of [
        `https://other999.private.blob.vercel-storage.com/${blob_pathname}`,
        `https://other999.public.blob.vercel-storage.com/${blob_pathname}`,
        `https://abc123.x.private.blob.vercel-storage.com/${blob_pathname}`,
      ]) {
        expect(isCreativeBlobForMba({ blob_pathname, blob_url }, "acme001")).toBe(false)
      }
    })
  })

  it("refuses an empty or malformed campaign number", () => {
    expect(isCreativeBlobForMba({ blob_pathname: "creative//a.png", blob_url: "creative//a.png" }, "")).toBe(false)
    expect(
      isCreativeBlobForMba({ blob_pathname: "creative/a/b/c.png", blob_url: "creative/a/b/c.png" }, "a/b"),
    ).toBe(false)
  })

  it("serves inline only raster images and plain video", () => {
    for (const mime of ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "video/mp4", "video/webm", "IMAGE/PNG"]) {
      expect(isInlineSafeCreativeMime(mime)).toBe(true)
    }
    for (const mime of ["image/svg+xml", "text/html", "application/xhtml+xml", "application/pdf", "application/zip", ""]) {
      expect(isInlineSafeCreativeMime(mime)).toBe(false)
    }
  })
})
