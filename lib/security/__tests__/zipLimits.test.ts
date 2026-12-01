/** L11: zip entries are inflated with a byte count, never trusting the sizes the archive declares. */
import assert from "node:assert/strict"
import test from "node:test"
import JSZip from "jszip"

import { assertZipWithin, readZipEntryCapped, ZipLimitError } from "../zipLimits"

const MB = 1024 * 1024

async function zipOf(files: Record<string, Uint8Array | string>): Promise<Buffer> {
  const zip = new JSZip()
  for (const [name, data] of Object.entries(files)) zip.file(name, data)
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" })
}

/** Rewrites every declared uncompressed size in the archive to `size`, as a hostile zip would. */
function lieAboutSizes(buf: Buffer, size: number): Buffer {
  const out = Buffer.from(buf)
  for (let i = 0; i + 4 <= out.length; i++) {
    const sig = out.readUInt32LE(i)
    if (sig === 0x04034b50) out.writeUInt32LE(size, i + 22)
    if (sig === 0x02014b50) out.writeUInt32LE(size, i + 24)
  }
  return out
}

test("an entry within the cap reads in full", async () => {
  const zip = await JSZip.loadAsync(await zipOf({ "index.html": "<html>hi</html>" }))
  const data = await readZipEntryCapped(zip.file("index.html")!, 1 * MB)
  assert.equal(Buffer.from(data).toString("utf8"), "<html>hi</html>")
})

test("an entry over the cap is refused", async () => {
  const zip = await JSZip.loadAsync(await zipOf({ "big.bin": new Uint8Array(3 * MB) }))
  await assert.rejects(readZipEntryCapped(zip.file("big.bin")!, 1 * MB), ZipLimitError)
})

test("an entry whose declared size lies is refused by counted bytes", async () => {
  const zip = await JSZip.loadAsync(lieAboutSizes(await zipOf({ "big.bin": new Uint8Array(8 * MB) }), 10))
  await assert.rejects(readZipEntryCapped(zip.file("big.bin")!, 1 * MB), ZipLimitError)
})

test("assertZipWithin counts every entry against the total and the entry count", async () => {
  const buf = await zipOf({ "a.bin": new Uint8Array(600 * 1024), "b.bin": new Uint8Array(600 * 1024) })
  await assertZipWithin(await JSZip.loadAsync(buf), { maxTotalBytes: 2 * MB, maxEntryBytes: 1 * MB, maxEntries: 10 })
  await assert.rejects(
    assertZipWithin(await JSZip.loadAsync(buf), { maxTotalBytes: 1 * MB, maxEntryBytes: 1 * MB, maxEntries: 10 }),
    (e: Error) => e instanceof ZipLimitError && /in total/.test(e.message),
  )
  await assert.rejects(
    assertZipWithin(await JSZip.loadAsync(buf), { maxTotalBytes: 2 * MB, maxEntryBytes: 1 * MB, maxEntries: 1 }),
    ZipLimitError,
  )
})
