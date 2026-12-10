import assert from "node:assert/strict"
import test from "node:test"
import { deliverableTaskLines, scopeTaskHref } from "../scopeTasks.js"

test("deliverable lines lose bullets and blanks", () => {
  assert.deepEqual(deliverableTaskLines("- Keyword research\n\n• Monthly report\n2. Audit\n  * Fix titles  "), [
    "Keyword research",
    "Monthly report",
    "Audit",
    "Fix titles",
  ])
  assert.equal(deliverableTaskLines(Array.from({ length: 30 }, (_, i) => `Item ${i}`).join("\n")).length, 20)
  assert.deepEqual(deliverableTaskLines(null), [])
})

test("each task link opens a filled compose in /tasks with the client and a link back", () => {
  const href = scopeTaskHref({ line: "Monthly report", clientId: 7, scopeRef: "krusty_sow007", projectName: "Summer SEO", scopeUrl: "https://app.example/scopes-of-work/12" })
  const qs = new URLSearchParams(href.split("?")[1])
  assert.ok(href.startsWith("/tasks?"))
  assert.equal(qs.get("compose"), "task")
  assert.equal(qs.get("pf_title"), "Monthly report")
  assert.equal(qs.get("pf_client"), "7")
  assert.match(qs.get("pf_desc") ?? "", /krusty_sow007[\s\S]*https:\/\/app\.example\/scopes-of-work\/12/)
})
