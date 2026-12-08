import assert from "node:assert/strict"
import test from "node:test"

import { M365_TOKEN_KEY_VERSION, openToken, sealToken } from "../tokenCrypto"

const env = { APP_SIGNING_SECRET: "x".repeat(48) }
const other = { APP_SIGNING_SECRET: "y".repeat(48) }

test("seals and opens a token for its owner", async () => {
  const sealed = await sealToken("refresh-abc", "luke@example.com", env)
  assert.equal(sealed.keyVersion, M365_TOKEN_KEY_VERSION)
  assert.ok(!sealed.ciphertext.includes("refresh-abc"))
  assert.equal(await openToken(sealed, "luke@example.com", env), "refresh-abc")
})

test("a fresh IV each time", async () => {
  const a = await sealToken("t", "a@example.com", env)
  const b = await sealToken("t", "a@example.com", env)
  assert.notEqual(a.iv, b.iv)
  assert.notEqual(a.ciphertext, b.ciphertext)
})

test("won't open for another owner, another secret, another version or a changed byte", async () => {
  const sealed = await sealToken("refresh-abc", "luke@example.com", env)
  assert.equal(await openToken(sealed, "brad@example.com", env), null)
  assert.equal(await openToken(sealed, "luke@example.com", other), null)
  assert.equal(await openToken({ ...sealed, keyVersion: sealed.keyVersion + 1 }, "luke@example.com", env), null)
  const flipped = sealed.ciphertext.slice(0, -2) + (sealed.ciphertext.endsWith("A") ? "BB" : "AA")
  assert.equal(await openToken({ ...sealed, ciphertext: flipped }, "luke@example.com", env), null)
})

test("refuses to seal without APP_SIGNING_SECRET", async () => {
  await assert.rejects(() => sealToken("t", "a@example.com", {}), /APP_SIGNING_SECRET/)
})
