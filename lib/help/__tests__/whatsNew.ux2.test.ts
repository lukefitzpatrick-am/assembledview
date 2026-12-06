import assert from "node:assert/strict"
import test from "node:test"

import { hasUnseen, recentNotes, WHATS_NEW } from "../whatsNew"

const n = (date: string) => ({ date, text: date })

test("UX2 What's new: last 30 days, newest first, five at most, nothing from the future", () => {
  const notes = [n("2026-10-01"), n("2026-12-01"), n("2026-12-05"), n("2026-12-09"), n("2026-11-10")]
  assert.deepEqual(recentNotes(notes, "2026-12-06").map((x) => x.date), ["2026-12-05", "2026-12-01", "2026-11-10"])
  const many = ["01", "02", "03", "04", "05", "06"].map((d) => n(`2026-12-${d}`))
  assert.equal(recentNotes(many, "2026-12-06").length, 5)
})

test("UX2 What's new: the dot shows until the newest note has been seen", () => {
  const notes = [n("2026-12-01"), n("2026-12-07")]
  assert.equal(hasUnseen(notes, null), true)
  assert.equal(hasUnseen(notes, "2026-12-01"), true)
  assert.equal(hasUnseen(notes, "2026-12-07"), false)
  assert.equal(hasUnseen([], null), false)
})

test("UX2 What's new: every note is a dated plain sentence with an in-app link", () => {
  for (const note of WHATS_NEW) {
    assert.match(note.date, /^\d{4}-\d{2}-\d{2}$/)
    assert.ok(note.text.endsWith("."), note.text)
    if (note.href) assert.match(note.href, /^\/[^/]/)
  }
})
