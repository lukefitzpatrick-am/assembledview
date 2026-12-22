process.env.TZ = "UTC"

import assert from "node:assert/strict"
import test from "node:test"

import {
  formatDateWords,
  formatFieldDate,
  isoToLocalDate,
  localDateToIso,
  parseTypedDate,
  parseTypedMonth,
} from "../typedDate"

const today = new Date(2026, 11, 22) // 22 Dec 2026
const read = (s: string) => {
  const d = parseTypedDate(s, today)
  return d ? formatFieldDate(d) : null
}

test("reads day-first dates in every common shape", () => {
  for (const s of ["03/02/2027", "3/2/27", "3-2-2027", "3.2.27", "030227", "03022027", "3 feb 2027", "3rd Feb 2027", "Feb 3 2027", "2027-02-03", "february 3, 2027"]) {
    assert.equal(read(s), "03/02/2027", s)
  }
})

test("a date with no year is the next one, unless it was in the last 3 months (Q931)", () => {
  assert.equal(read("3/2"), "03/02/2027")
  assert.equal(read("1/11"), "01/11/2026")
  assert.equal(read("1/9"), "01/09/2027")
  assert.equal(read("25 dec"), "25/12/2026")
  // Early in the year a recent December is last year's (review DP1).
  const jan = new Date(2027, 0, 10)
  assert.equal(formatFieldDate(parseTypedDate("15/12", jan)!), "15/12/2026")
  assert.equal(formatFieldDate(parseTypedDate("15/9", jan)!), "15/09/2027")
  assert.equal(formatFieldDate(parseTypedDate("3/2", jan)!), "03/02/2027")
})

test("words and offsets", () => {
  assert.equal(read("today"), "22/12/2026")
  assert.equal(read("tomorrow"), "23/12/2026")
  assert.equal(read("+7"), "29/12/2026")
  assert.equal(read("+2w"), "05/01/2027")
  assert.equal(read("-1m"), "22/11/2026")
})

test("refuses days that do not exist and anything else", () => {
  for (const s of ["31/02/2027", "29/02/2027", "13/13/2027", "hello", "", "2027", "3/"]) {
    assert.equal(parseTypedDate(s, today), null, s)
  }
  assert.equal(read("29/02/2028"), "29/02/2028")
})

test("months", () => {
  for (const s of ["02/2027", "2/27", "2027-02", "Feb 2027", "feb 27"]) {
    assert.equal(formatFieldDate(parseTypedMonth(s)!), "01/02/2027", s)
  }
  assert.equal(parseTypedMonth("13/2027"), null)
  assert.equal(parseTypedMonth("hello"), null)
})

test("iso round trip and words", () => {
  assert.equal(localDateToIso(isoToLocalDate("2027-02-03")), "2027-02-03")
  assert.equal(isoToLocalDate(""), undefined)
  assert.equal(isoToLocalDate("2027-02-31"), undefined)
  assert.equal(localDateToIso(undefined), "")
  assert.equal(formatDateWords(new Date(2027, 1, 3)), "Wed 3 February 2027")
})
