/**
 * B48 (S16 A): a switch can't be turned on while a requirement is off, or
 * off while a switch that requires it is on. One rule
 * (`featureToggleRefusal`) for /admin/features and setFeatureSwitch.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { buildFeaturePageModel } from "@/lib/features/pageModel"
import { effectiveFeatureOn, featureToggleRefusal } from "@/lib/features/registry"

function rule(on: string[], markers: string[] = ["0123_data_quality_items"]) {
  const raw = (k: string) => on.includes(k)
  const applied = (m: string) => markers.includes(m)
  return (key: string, enabled: boolean) => featureToggleRefusal(key, enabled, raw, (k) => effectiveFeatureOn(k, raw, applied), applied)
}

test("on is refused while a requirement is off, naming it", () => {
  assert.equal(rule([])("unmatched_delivery_queue", true), "Turn on Unmapped delivery first: this switch needs it.")
  assert.equal(rule(["unmapped_delivery"])("unmatched_delivery_queue", true), null)
})

test("a requirement counts only when it is live: its own requirements are on too", () => {
  // The queue is on but Unmapped delivery is off, so the queue is not live (and the refusal says why, V14).
  assert.equal(rule(["unmatched_delivery_queue"])("client_alias_on_relabel", true), "Unmatched delivery queue reads off until Unmapped delivery is on: this switch needs it.")
  assert.equal(rule([])("client_alias_on_relabel", true), "Turn on Unmatched delivery queue first: this switch needs it.")
  assert.equal(rule(["unmapped_delivery", "unmatched_delivery_queue"])("client_alias_on_relabel", true), null)
})

test("off is refused while a switch that requires it is on, naming them", () => {
  assert.equal(
    rule(["data_quality_queue", "data_quality_owner_emails", "data_quality_plan_list"])("data_quality_queue", false),
    "Turn off Data quality: owner emails and Data quality: plan problems list first: they need this switch.",
  )
  assert.equal(rule(["data_quality_queue", "data_quality_plan_list"])("data_quality_queue", false), "Turn off Data quality: plan problems list first: it needs this switch.")
  assert.equal(rule(["data_quality_queue"])("data_quality_queue", false), null)
  // A dependant's own value counts, even when it is not live, so nothing is left on with its requirement off.
  assert.equal(rule(["unmatched_delivery_queue", "client_alias_on_relabel"])("unmatched_delivery_queue", false), "Turn off Client alias on relabel first: it needs this switch.")
})

test("switches with no requirement and no dependant are never refused", () => {
  for (const enabled of [true, false]) {
    assert.equal(rule([])("billing_credits", enabled), null)
    assert.equal(rule(["billing_credits"])("billing_credits", enabled), null)
  }
})

test("/admin/features disables a refused toggle and says why", () => {
  const state = (key: string, enabled: boolean) => ({ key, enabled, source: "switch" as const, row: null })
  const rows = buildFeaturePageModel({
    ready: true,
    states: [state("data_quality_queue", true), state("data_quality_plan_list", true), state("unmapped_delivery", false), state("unmatched_delivery_queue", false)],
    roles: { admin: true, financeAdmin: true },
    markers: ["0123_data_quality_items"],
  }).flatMap((g) => g.rows)
  const queue = rows.find((r) => r.key === "data_quality_queue")!
  assert.equal(queue.canToggle, false)
  assert.equal(queue.hint, "Turn off Data quality: plan problems list first: it needs this switch.")
  const queueOff = rows.find((r) => r.key === "unmatched_delivery_queue")!
  assert.equal(queueOff.canToggle, false)
  assert.equal(queueOff.hint, "Turn on Unmapped delivery first: this switch needs it.")
  const planList = rows.find((r) => r.key === "data_quality_plan_list")!
  assert.equal(planList.canToggle, true)
  const emails = rows.find((r) => r.key === "data_quality_owner_emails")!
  assert.equal(emails.canToggle, true, "the queue is on, so its owner emails can go on")
})
