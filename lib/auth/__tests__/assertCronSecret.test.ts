/** I1: the cron secret is compared in constant time, and an unset secret refuses everything. */
import assert from "node:assert/strict"
import test from "node:test"

import { assertCronSecret, secretsEqual } from "../assertCronSecret"

const req = (h: Record<string, string | undefined>) => ({ headers: new Headers(Object.entries(h).filter((e): e is [string, string] => typeof e[1] === "string")) })

test("the header or the bearer token must match exactly", () => {
  const prev = process.env.CRON_SECRET
  process.env.CRON_SECRET = "s3cret-value"
  try {
    assert.equal(assertCronSecret(req({ "x-cron-secret": "s3cret-value" })), true)
    assert.equal(assertCronSecret(req({ authorization: "Bearer s3cret-value" })), true)
    for (const h of [{}, { "x-cron-secret": "s3cret-valu" }, { "x-cron-secret": "s3cret-value2" }, { authorization: "s3cret-value" }, { authorization: "Bearer " }]) {
      assert.equal(assertCronSecret(req(h)), false, JSON.stringify(h))
    }
    delete process.env.CRON_SECRET
    assert.equal(assertCronSecret(req({ "x-cron-secret": "" })), false)
  } finally {
    process.env.CRON_SECRET = prev
  }
})

test("secretsEqual compares any lengths without throwing", () => {
  assert.equal(secretsEqual("abc", "abc"), true)
  assert.equal(secretsEqual("abc", "abcd"), false)
  assert.equal(secretsEqual("", "x"), false)
})
