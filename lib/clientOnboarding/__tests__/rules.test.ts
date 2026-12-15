import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { buildOnboardingView, itemChangeProblem, latenessFor, type StoredItem } from "../rules"
import { DEFAULT_TEMPLATE_ITEMS, type AutoRule } from "../template"

const full = DEFAULT_TEMPLATE_ITEMS.filter((i) => i.template === "full")
const light = DEFAULT_TEMPLATE_ITEMS.filter((i) => i.template === "light")
const stored = (key: string, patch: Partial<StoredItem>): StoredItem => ({
  key, state: "todo", note: null, ownerEmail: null, waitingSince: null, doneBy: null, doneAt: null, ...patch,
})
const view = (over: Partial<Parameters<typeof buildOnboardingView>[0]> = {}) =>
  buildOnboardingView({
    template: "full",
    startDate: "2026-12-07",
    leadEmail: "sandy@assembledmedia.com.au",
    items: full,
    stored: [],
    evidence: new Set<AutoRule>(),
    today: "2026-12-15",
    ...over,
  })

test("the seed has 47 full items and 24 light ones, keys unique per checklist", () => {
  assert.equal(full.length, 47)
  assert.equal(light.length, 24)
  for (const list of [full, light]) assert.equal(new Set(list.map((i) => i.key)).size, list.length)
  assert.ok(light.every((i) => i.dueDay <= 14))
})

/** Auto rules 0169 and 0174 added to seeded rows; 0168 seeded them as NULL. */
const ADDED_BY_0169: Record<string, string> = { "1.10": "contract_made", "1.11": "contract_signed" }
const ADDED_BY_0174: Record<string, string> = { "1.16": "pitch" }

test("SQL 0168 seeds exactly the TS checklist, with the auto rules 0169 and 0174 add on top", () => {
  const sqlText = readFileSync("db/migrations/0168_client_onboarding.sql", "utf8")
  const rows = [...sqlText.matchAll(/^\s+\('(full|light)', '([0-9.]+)', (\d), '((?:[^']|'')*)', '((?:[^']|'')*)', '((?:[^']|'')*)', (\d+), '(R|D30)', (NULL|'[a-z]+'), (\d+)\)/gm)]
  assert.equal(rows.length, DEFAULT_TEMPLATE_ITEMS.length)
  rows.forEach((m, i) => {
    const t = DEFAULT_TEMPLATE_ITEMS[i]
    assert.deepEqual(
      [m[1], m[2], Number(m[3]), m[4].replace(/''/g, "'"), Number(m[7]), m[8], m[9] === "NULL" ? null : m[9].slice(1, -1), Number(m[10])],
      [t.template, t.key, t.phase, t.label, t.dueDay, t.required, ADDED_BY_0169[t.key] || ADDED_BY_0174[t.key] ? null : t.auto, t.sort],
    )
  })
  assert.equal(readFileSync("sql/supabase/2026-12-15_0168_client_onboarding_SUPABASE.sql", "utf8").includes(sqlText.slice(sqlText.indexOf("DO $$"))), true)
  const m0169 = readFileSync("db/migrations/0169_client_contracts.sql", "utf8")
  for (const [key, rule] of Object.entries(ADDED_BY_0169)) {
    assert.equal(DEFAULT_TEMPLATE_ITEMS.filter((t) => t.key === key).every((t) => t.auto === rule), true)
    assert.match(m0169, new RegExp(`SET auto_rule = '${rule}'\\s+WHERE item_key = '${key.replace(".", "\\.")}'`))
  }
  assert.equal(readFileSync("sql/supabase/2026-12-15_0169_client_contracts_SUPABASE.sql", "utf8").includes(m0169.slice(m0169.indexOf("DO $$"))), true)
  const m0174 = readFileSync("db/migrations/0174_client_pitch_auto.sql", "utf8")
  const run0174 = readFileSync("sql/supabase/2026-12-16_0174_client_pitch_auto_SUPABASE.sql", "utf8")
  for (const [key, rule] of Object.entries(ADDED_BY_0174)) {
    assert.equal(DEFAULT_TEMPLATE_ITEMS.filter((t) => t.key === key).every((t) => t.auto === rule), true)
    const set = new RegExp(`SET auto_rule = '${rule}'\\s+WHERE item_key = '${key.replace(".", "\\.")}' AND auto_rule IS NULL`)
    assert.match(m0174, set)
    assert.match(run0174, set)
  }
})

test("lateness: amber at 3 business days, red at 10", () => {
  assert.deepEqual([0, 1, 2, 3, 9, 10].map(latenessFor), ["none", "over", "over", "amber", "amber", "red"])
})

test("start and owners tick themselves; evidence ticks its item; not needed beats evidence", () => {
  const v = view({ evidence: new Set<AutoRule>(["details"]), stored: [stored("1.6", { state: "not_needed", note: "no fees" })] })
  const item = (k: string) => v.phases.flatMap((p) => p.items).find((i) => i.key === k)!
  assert.equal(item("1.3").state, "done")
  assert.equal(item("1.3").doneBy, "AV")
  assert.equal(item("1.4").autoDone, true)
  assert.equal(item("1.6").state, "not_needed")
  assert.equal(item("1.6").autoDone, false)
  // 5.1 is open: items owned by roles other than the account lead have no owner yet.
  assert.equal(item("5.1").state, "todo")
  // The account lead's items default to the lead.
  assert.equal(item("1.1").ownerEmail, "sandy@assembledmedia.com.au")
})

test("due dates, overdue and waiting on the client", () => {
  const v = view({
    today: "2026-12-29",
    stored: [stored("1.9", { state: "waiting", waitingSince: "2026-12-08" })],
  })
  const item = (k: string) => v.phases.flatMap((p) => p.items).find((i) => i.key === k)!
  // 1.1 due day 5 = 12 Dec (Saturday); 29 Dec is 11 weekdays later.
  assert.equal(item("1.1").dueDate, "2026-12-12")
  assert.equal(item("1.1").lateness, "red")
  // Waiting since Tue 8 Dec: 15 weekdays to 29 Dec.
  assert.equal(item("1.9").lateness, "red")
  assert.equal(item("1.9").state, "waiting")
  // 4.x due day 30 = 6 Jan, not yet late.
  assert.equal(item("4.1").lateness, "none")
  assert.equal(v.day, 23)
  assert.equal(v.totalDays, 30)
})

test("Ready needs every R item; close needs everything", () => {
  const rKeys = full.filter((i) => i.required === "R" && !i.auto).map((i) => i.key)
  const done = rKeys.map((k) => stored(k, { state: "done" }))
  const v = view({ stored: done, evidence: new Set<AutoRule>(["details", "fees", "retainer", "team", "contract_made", "contract_signed"]) })
  assert.deepEqual(v.readyLeft.map((i) => i.key), [])
  assert.ok(v.closeLeft.length > 0)
})

test("5.3 never blocks the close; auto items keep their stored state; owners ticks once every open item has one", () => {
  const owned = full.map((i) => stored(i.key, { ownerEmail: "x@assembledmedia.com.au" }))
  const v = view({ stored: [...owned, stored("1.4", { state: "todo", ownerEmail: "x@assembledmedia.com.au" })], evidence: new Set<AutoRule>(["details"]) })
  const item = (k: string) => v.phases.flatMap((p) => p.items).find((i) => i.key === k)!
  assert.equal(item("1.4").state, "done")
  assert.equal(item("1.4").storedState, "todo")
  assert.equal(item("5.1").state, "done")
  assert.ok(!v.closeLeft.some((i) => i.key === "5.3"))
  assert.ok(v.closeLeft.some((i) => i.key === "5.2"))
})

test("not needed asks for a reason", () => {
  assert.equal(itemChangeProblem("not_needed", " "), "Say why it is not needed.")
  assert.equal(itemChangeProblem("not_needed", "no social"), null)
  assert.equal(itemChangeProblem("done", null), null)
})
