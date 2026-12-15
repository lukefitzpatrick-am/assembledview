/**
 * B48 (S28 A prep): a switch that names a migration marker reads off until
 * the marker exists, and can't be turned on before it.
 * lib/db/markers is the one marker reader, cached per instance.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { isMarkerApplied, MARKER_RECHECK_MS, setMarkerReaderForTests } from "@/lib/db/markers"
import { buildFeaturePageModel } from "@/lib/features/pageModel"
import { effectiveFeatureOn, FEATURE_MARKERS, featureDefinition, featureToggleRefusal, type FeatureRow } from "@/lib/features/registry"
import { isFeatureOn, readClientFeatureSnapshot, setFeatureRowReaderForTests } from "@/lib/features/server"

const row = (key: string): FeatureRow => ({ key, enabled: true, updatedAt: null, updatedBy: null, updatedByName: null, note: null })
const ALL_ON = ["codex_notifications", "codex_routines", "roster_rules"]

test("the Codex routines and team list switches name their markers; every marker key is a migration key", () => {
  assert.equal(featureDefinition("codex_routines")?.requiresMarker, "0133_codex_phase4")
  assert.equal(featureDefinition("roster_rules")?.requiresMarker, "0119_team_members_roster_rules")
  for (const m of FEATURE_MARKERS) assert.match(m, /^\d{4}_[a-z0-9_]+$/)
})

test("a missing marker: the switch reads off on the server and in the snapshot", async () => {
  try {
    setFeatureRowReaderForTests(async () => new Map(ALL_ON.map((k) => [k, row(k)])), ["0119_team_members_roster_rules"])
    assert.equal(await isFeatureOn("codex_routines", {}), false)
    assert.equal(await isFeatureOn("codex_notifications", {}), true)
    assert.equal(await isFeatureOn("roster_rules", {}), true)
    const snapshot = await readClientFeatureSnapshot({})
    assert.equal(snapshot.codex_routines, false)
    assert.equal(snapshot.codex_notifications, true)
    setFeatureRowReaderForTests(async () => new Map(ALL_ON.map((k) => [k, row(k)])))
    assert.equal(await isFeatureOn("codex_routines", {}), true, "with every marker in place")
  } finally {
    setFeatureRowReaderForTests(null)
  }
})

test("turning on is refused until the marker exists; the page says so", () => {
  const raw = () => false
  const none = () => false
  assert.equal(
    featureToggleRefusal("codex_routines", true, raw, (k) => effectiveFeatureOn(k, raw, none), none),
    "Run migration 0133_codex_phase4 first: this switch needs it.",
  )
  const page = (markers: string[]) =>
    buildFeaturePageModel({
      ready: true,
      states: [],
      roles: { admin: true, financeAdmin: true },
      markers,
    })
      .flatMap((g) => g.rows)
      .find((r) => r.key === "roster_rules")!
  assert.equal(page([]).canToggle, false)
  assert.equal(page([]).hint, "Run migration 0119_team_members_roster_rules first: this switch needs it.")
  assert.equal(page(["0119_team_members_roster_rules"]).canToggle, true)
})

test("a switch saved on before its migration: the page says it reads off (V14)", () => {
  const states = ["codex_notifications", "codex_routines"].map((key) => ({ key, enabled: true, source: "switch" as const, row: null }))
  const rows = (markers: string[]) =>
    new Map(
      buildFeaturePageModel({ ready: true, states, roles: { admin: true, financeAdmin: true }, markers })
        .flatMap((g) => g.rows)
        .map((r) => [r.key, r]),
    )
  const before = rows([])
  assert.equal(before.get("codex_routines")!.enabled, true)
  assert.equal(before.get("codex_routines")!.hint, "Reads off until migration 0133_codex_phase4 runs.")
  assert.equal(before.get("codex_notifications")!.hint, "Turn off Tasks: Monday client brief first: it needs this switch.")
  const after = rows(["0133_codex_phase4"])
  assert.equal(after.get("codex_routines")!.hint, null, "no migration note once it ran")
  // A requirement saved off keeps the old wording.
  const raw = (k: string) => k === "codex_routines"
  assert.equal(featureToggleRefusal("codex_routines", true, raw, () => false, () => true), "Turn on Tasks: notifications first: this switch needs it.")
})

test("lib/db/markers: an applied marker is kept; a missing one is read again after the recheck; a failed read is not cached", async () => {
  const asked: string[] = []
  let present = new Set<string>()
  let fail = false
  setMarkerReaderForTests(async (key) => {
    asked.push(key)
    if (fail) throw new Error("db down")
    return present.has(key)
  })
  const warn = console.warn
  console.warn = () => {}
  try {
    assert.equal(await isMarkerApplied("0118_codex_s1_projects"), false)
    assert.equal(await isMarkerApplied("0118_codex_s1_projects"), false)
    assert.equal(asked.length, 1, "a missing marker is not read again inside the recheck window")
    assert.equal(MARKER_RECHECK_MS, 60_000)
    present = new Set(["0117_codex_saved_views"])
    fail = true
    assert.equal(await isMarkerApplied("0117_codex_saved_views"), false, "a failed read is not applied")
    fail = false
    assert.equal(await isMarkerApplied("0117_codex_saved_views"), true, "and not cached")
    present = new Set()
    assert.equal(await isMarkerApplied("0117_codex_saved_views"), true, "applied stays applied")
    assert.deepEqual(asked, ["0118_codex_s1_projects", "0117_codex_saved_views", "0117_codex_saved_views"])
  } finally {
    console.warn = warn
    setMarkerReaderForTests(null)
  }
})

test("lib/db/markers: a missing marker is read again once MARKER_RECHECK_MS has passed (RELFIX1, B48 R3)", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-17T00:00:00Z") })
  let present = false
  let reads = 0
  setMarkerReaderForTests(async () => {
    reads += 1
    return present
  })
  try {
    assert.equal(await isMarkerApplied("0118_codex_s1_projects"), false)
    present = true // Luke runs the migration
    t.mock.timers.tick(MARKER_RECHECK_MS - 1)
    assert.equal(await isMarkerApplied("0118_codex_s1_projects"), false, "inside the window: the cached answer")
    assert.equal(reads, 1)
    t.mock.timers.tick(1)
    assert.equal(await isMarkerApplied("0118_codex_s1_projects"), true, "after the window: read again")
    assert.equal(reads, 2)
  } finally {
    setMarkerReaderForTests(null)
  }
})

test("FINALfix (X3): roster_rules can't be turned on before 0119 and reads off without it", async () => {
  const none = () => false
  const all = () => true
  const off = () => false
  assert.equal(
    featureToggleRefusal("roster_rules", true, off, (k) => effectiveFeatureOn(k, off, none), none),
    "Run migration 0119_team_members_roster_rules first: this switch needs it.",
  )
  assert.equal(featureToggleRefusal("roster_rules", true, off, (k) => effectiveFeatureOn(k, off, all), all), null)
  try {
    setFeatureRowReaderForTests(async () => new Map([["roster_rules", row("roster_rules")]]), [])
    assert.equal(await isFeatureOn("roster_rules", {}), false)
    setFeatureRowReaderForTests(async () => new Map([["roster_rules", row("roster_rules")]]))
    assert.equal(await isFeatureOn("roster_rules", {}), true)
  } finally {
    setFeatureRowReaderForTests(null)
  }
})
