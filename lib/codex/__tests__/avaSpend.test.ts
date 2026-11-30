/** Codex phase 4 AVA spend (P4-D6): the cost maths and the cap constants. */
import assert from "node:assert/strict"
import { test } from "node:test"

test("cost: Opus list prices in micro US dollars, rounded up; Australian dollars at the fixed rate", async () => {
  const { avaCostMicroUsd, CODEX_AVA_MONTHLY_CAP_AUD, CODEX_AUD_PER_USD, microUsdToAud } = await import("../avaSpend.js")
  assert.equal(avaCostMicroUsd({ inputTokens: 1_000_000, outputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 }), 4_000_000)
  assert.equal(avaCostMicroUsd({ inputTokens: 1000, outputTokens: 1000, cacheCreationInputTokens: 1000, cacheReadInputTokens: 1000 }), 29_200)
  assert.equal(avaCostMicroUsd({ inputTokens: 0, outputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 1 }), 1, "rounded up")
  assert.equal(CODEX_AVA_MONTHLY_CAP_AUD, 150)
  assert.equal(CODEX_AUD_PER_USD, 1.55)
  assert.equal(microUsdToAud(1_000_000), 1.55)
})

