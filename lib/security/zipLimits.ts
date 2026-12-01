/**
 * Zip inflate limits (security review L11). The sizes a zip declares can lie,
 * so entries are inflated as a stream and the real bytes are counted; reading
 * stops as soon as a cap is passed.
 */
import JSZip from "jszip"

type ZipStream = {
  on(event: "data", cb: (chunk: Uint8Array) => void): ZipStream
  on(event: "error", cb: (err: Error) => void): ZipStream
  on(event: "end", cb: () => void): ZipStream
  pause(): ZipStream
  resume(): ZipStream
}

export class ZipLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ZipLimitError"
  }
}

/** Inflates one entry, refusing with `tooBig` past `maxBytes`. Keeps the chunks only when asked. */
function inflateCapped(
  entry: JSZip.JSZipObject,
  maxBytes: number,
  keep: boolean,
  tooBig: string,
): Promise<{ chunks: Uint8Array[]; total: number }> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = []
    let total = 0
    let done = false
    // internalStream is JSZip's documented streaming read; its typings omit it.
    const stream = (entry as unknown as { internalStream(type: "uint8array"): ZipStream }).internalStream("uint8array")
    stream
      .on("data", (chunk: Uint8Array) => {
        if (done) return
        total += chunk.byteLength
        if (total > maxBytes) {
          done = true
          stream.pause()
          reject(new ZipLimitError(tooBig))
          return
        }
        if (keep) chunks.push(chunk)
      })
      .on("error", (err: Error) => {
        if (done) return
        done = true
        reject(err)
      })
      .on("end", () => {
        if (done) return
        done = true
        resolve({ chunks, total })
      })
      .resume()
  })
}

/** Inflates one entry, refusing once more than `maxBytes` have come out. */
export async function readZipEntryCapped(entry: JSZip.JSZipObject, maxBytes: number): Promise<Uint8Array> {
  const { chunks } = await inflateCapped(entry, maxBytes, true, `zip entry ${entry.name} unpacks past ${maxBytes} bytes`)
  return Buffer.concat(chunks)
}

export type ZipLimits = { maxTotalBytes: number; maxEntryBytes: number; maxEntries: number }

/** Inflates every file entry once, counting bytes without keeping them, and refuses an archive past any limit. */
export async function assertZipWithin(zip: JSZip, limits: ZipLimits): Promise<void> {
  const entries = Object.values(zip.files).filter((f) => !f.dir)
  if (entries.length > limits.maxEntries) throw new ZipLimitError(`zip has more than ${limits.maxEntries} entries`)
  let total = 0
  for (const entry of entries) {
    const left = limits.maxTotalBytes - total
    const tooBig =
      left < limits.maxEntryBytes
        ? `zip unpacks past ${limits.maxTotalBytes} bytes in total`
        : `zip entry ${entry.name} unpacks past ${limits.maxEntryBytes} bytes`
    total += (await inflateCapped(entry, Math.min(limits.maxEntryBytes, left), false, tooBig)).total
  }
}

/**
 * Spreadsheet (xlsx) limits. Real partner files unpack to a few MB; ExcelJS
 * holds a loaded workbook at several times its XML size, so the cap stays low.
 */
export const XLSX_LIMITS: ZipLimits = { maxTotalBytes: 50 * 1024 * 1024, maxEntryBytes: 50 * 1024 * 1024, maxEntries: 5000 }

/** Checks an .xlsx (a zip) unpacks within XLSX_LIMITS before a parser loads it whole. */
export async function assertXlsxWithin(buffer: Buffer | Uint8Array | ArrayBuffer, limits: ZipLimits = XLSX_LIMITS): Promise<void> {
  await assertZipWithin(await JSZip.loadAsync(buffer), limits)
}
