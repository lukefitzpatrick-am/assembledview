import assert from "node:assert/strict"
import test from "node:test"

import { noticeAudience, RELEASE_NOTICE, shouldShowNotice } from "../releaseNotice"

test("WN1 release notice: staff are admins, clients are clients, nobody while viewing as a client", () => {
  assert.equal(noticeAudience({ isAdmin: true, isClient: false, viewingAs: false }), "staff")
  assert.equal(noticeAudience({ isAdmin: true, isClient: true, viewingAs: false }), "staff")
  assert.equal(noticeAudience({ isAdmin: false, isClient: true, viewingAs: false }), "client")
  assert.equal(noticeAudience({ isAdmin: false, isClient: false, viewingAs: false }), null)
  assert.equal(noticeAudience({ isAdmin: false, isClient: true, viewingAs: true }), null)
})

test("WN1 release notice: shows once, inside its dates", () => {
  const n = RELEASE_NOTICE
  assert.equal(shouldShowNotice(n, n.from, null), true)
  assert.equal(shouldShowNotice(n, n.until, "older-release"), true)
  assert.equal(shouldShowNotice(n, n.from, n.id), false)
  assert.equal(shouldShowNotice(n, "2026-12-15", null), false)
  assert.equal(shouldShowNotice(n, "2027-02-01", null), false)
})

test("WN1 release notice: plain sentences, in-app links, nothing internal or about money for clients", () => {
  for (const item of [...RELEASE_NOTICE.staff.items, ...RELEASE_NOTICE.client.items]) {
    assert.ok(item.text.endsWith("."), item.text)
    if (item.href) assert.match(item.href, /^\/[^/]/)
  }
  for (const item of RELEASE_NOTICE.client.items) {
    assert.equal(item.href, undefined)
    assert.doesNotMatch(item.text, /billing|invoice|finance|fee|Teams|Ava|Roz|pacing/i, item.text)
  }
})
