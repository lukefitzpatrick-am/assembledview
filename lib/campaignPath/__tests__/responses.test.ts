import assert from "node:assert/strict"
import test from "node:test"

import type { DriveChild } from "@/lib/m365/links/write"
import { numberedFolder, responseFiles } from "../responses"

const f = (name: string, over: Partial<DriveChild> = {}): DriveChild => ({ id: name, name, isFolder: false, size: 1000, webUrl: `https://x/${name}`, modified: "2027-01-02T00:00:00Z", ...over })
const dir = (name: string) => f(name, { isFolder: true })

test("numberedFolder finds 04 by its number, not by the words after it", () => {
  const kids = [dir("01. Brief"), dir("04. Media Response"), dir("40. Other"), f("04. notes.xlsx")]
  assert.equal(numberedFolder(kids, 4)?.name, "04. Media Response")
  assert.equal(numberedFolder(kids, 5), null)
  assert.equal(numberedFolder([dir("4. Responses")], 4)?.name, "4. Responses")
})

test("responseFiles: top files and one level of partner subfolders; non-schedules say why", () => {
  const top = [f("Overview.docx"), dir("Ooh Media"), f("Rates.xlsx")]
  const rows = responseFiles(top, new Map([["Ooh Media", [f("Ooh Sched.xlsx"), dir("old"), f("Ooh.pdf", { modified: "2027-01-05T00:00:00Z" })]]]))
  assert.deepEqual(rows.map((r) => `${r.partner ?? "-"}/${r.name}`), ["-/Overview.docx", "-/Rates.xlsx", "Ooh Media/Ooh.pdf", "Ooh Media/Ooh Sched.xlsx"])
  assert.equal(rows[0].problem, "Not a schedule file (.xlsx or .pdf).")
  assert.equal(rows[1].problem, null)
  assert.equal(responseFiles([f("Huge.xlsx", { size: 20 * 1024 * 1024 })], new Map())[0].problem, "Over 15 MB.")
})
