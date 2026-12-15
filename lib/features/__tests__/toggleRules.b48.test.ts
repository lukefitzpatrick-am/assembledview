/**
 * B48 (S16 A): a switch can't be turned on while a requirement is off, or
 * off while a switch that requires it is on. One rule
 * (`featureToggleRefusal`) for /admin/features and setFeatureSwitch.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { buildFeaturePageModel } from "@/lib/features/pageModel"
import { effectiveFeatureOn, featureToggleRefusal } from "@/lib/features/registry"

function rule(on: string[], markers: string[] = ["0133_codex_phase4"]) {
  const raw = (k: string) => on.includes(k)
  const applied = (m: string) => markers.includes(m)
  return (key: string, enabled: boolean) => featureToggleRefusal(key, enabled, raw, (k) => effectiveFeatureOn(k, raw, applied), applied)
}

test("on is refused while a requirement is off, naming it", () => {
  assert.equal(rule([])("codex_routines", true), "Turn on Tasks: notifications first: this switch needs it.")
  assert.equal(rule(["codex_notifications"])("codex_routines", true), null)
})

test("off is refused while a switch that requires it is on, naming it", () => {
  assert.equal(rule(["codex_notifications", "codex_routines"])("codex_notifications", false), "Turn off Tasks: Monday client brief first: it needs this switch.")
  assert.equal(rule(["codex_notifications"])("codex_notifications", false), null)
  // A dependant's own value counts, even when it is not live, so nothing is left on with its requirement off.
  assert.equal(rule(["codex_notifications", "codex_routines"], [])("codex_notifications", false), "Turn off Tasks: Monday client brief first: it needs this switch.")
})

test("switches with no requirement and no dependant are never refused", () => {
  for (const enabled of [true, false]) {
    assert.equal(rule([])("billing_credits", enabled), null)
    assert.equal(rule(["billing_credits"])("billing_credits", enabled), null)
  }
})

test("/admin/features disables a refused toggle and says why", () => {
  const state = (key: string, enabled: boolean) => ({ key, enabled, source: "switch" as const, row: null })
  const page = (states: ReturnType<typeof state>[]) =>
    new Map(
      buildFeaturePageModel({ ready: true, states, roles: { admin: true, financeAdmin: true }, markers: ["0133_codex_phase4"] })
        .flatMap((g) => g.rows)
        .map((r) => [r.key, r]),
    )
  const on = page([state("codex_notifications", true), state("codex_routines", true)])
  assert.equal(on.get("codex_notifications")!.canToggle, false)
  assert.equal(on.get("codex_notifications")!.hint, "Turn off Tasks: Monday client brief first: it needs this switch.")
  assert.equal(on.get("codex_routines")!.canToggle, true)
  const off = page([state("codex_notifications", false), state("codex_routines", false)])
  assert.equal(off.get("codex_routines")!.canToggle, false)
  assert.equal(off.get("codex_routines")!.hint, "Turn on Tasks: notifications first: this switch needs it.")
  assert.equal(off.get("codex_notifications")!.canToggle, true)
})
