import assert from "node:assert/strict"
import test from "node:test"

import {
  clampPerPage,
  parseStatusFilter,
  resolveListAssigneeEmail,
  resolveListAssigneeScope,
} from "../queryHelpers.js"
import { userHasCodexShadowAccess } from "../shadowRoles.js"

test("parseStatusFilter accepts single + CSV", () => {
  assert.deepEqual(parseStatusFilter(null), undefined)
  assert.deepEqual(parseStatusFilter("todo"), ["todo"])
  assert.deepEqual(parseStatusFilter("todo,done"), ["todo", "done"])
  assert.deepEqual(parseStatusFilter("  todo , waiting "), ["todo", "waiting"])
})

test("clampPerPage caps at 100", () => {
  assert.equal(clampPerPage(undefined), 50)
  assert.equal(clampPerPage(0), 50)
  assert.equal(clampPerPage(25), 25)
  assert.equal(clampPerPage(500), 100)
})

test("mine=1 ignores client-supplied assignee_email", () => {
  assert.equal(
    resolveListAssigneeEmail({
      mine: true,
      sessionEmail: "Admin@Example.com",
      queryAssigneeEmail: "other@evil.com",
    }),
    "admin@example.com"
  )
  assert.equal(
    resolveListAssigneeEmail({
      mine: false,
      sessionEmail: "admin@example.com",
      queryAssigneeEmail: "Other@Evil.com",
    }),
    "other@evil.com"
  )
})

test("mine scope uses mineForEmail (assigned OR created-by), not exact assignee only", () => {
  assert.deepEqual(
    resolveListAssigneeScope({
      mine: true,
      sessionEmail: "Admin@Example.com",
      queryAssigneeEmail: "other@evil.com",
    }),
    { mineForEmail: "admin@example.com" }
  )
  assert.deepEqual(
    resolveListAssigneeScope({
      mine: false,
      sessionEmail: "admin@example.com",
      queryAssigneeEmail: "Other@Evil.com",
    }),
    { assigneeEmail: "other@evil.com" }
  )
  assert.deepEqual(
    resolveListAssigneeScope({
      mine: false,
      sessionEmail: "admin@example.com",
      queryAssigneeEmail: null,
    }),
    {}
  )
})

test("userHasCodexShadowAccess keys off CODEX_SHADOW_ROLES", () => {
  assert.equal(userHasCodexShadowAccess(["admin"]), true)
  assert.equal(userHasCodexShadowAccess(["client"]), false)
  assert.equal(userHasCodexShadowAccess([]), false)
})
