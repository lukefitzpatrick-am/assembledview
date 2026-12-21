import assert from "node:assert/strict"
import { test } from "node:test"

import { countVague } from "../check-vague-errors.mjs"

test("counts the vague forms", () => {
  assert.equal(countVague(`return NextResponse.json({ error: "Failed to update client" }, { status: 500 })`), 1)
  assert.equal(countVague(`setError(e instanceof Error ? e.message : "Unknown error")`), 1)
  assert.equal(countVague("throw new Error(`Load failed: ${res.status}`)"), 1)
})

test("leaves plain messages and logs alone", () => {
  assert.equal(countVague(`console.error("Failed to list proposals:", error)`), 0)
  assert.equal(countVague(`{ error: "Couldn't save the client", code: "invalid_value" }`), 0)
  assert.equal(countVague(`writeFailureResponse(request, error, "Failed to create codex task:", "Couldn't create task")`), 0)
})
