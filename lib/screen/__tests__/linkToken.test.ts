import { describe, expect, it } from "vitest"

import { screenLinkState } from "@/lib/screen/linkState"
import { screenLinkToken, verifyScreenLinkToken } from "@/lib/screen/linkToken"
import { isScreenLinkPath } from "@/lib/screen/paths"

const KEY = "k".repeat(43)

describe("screen link tokens (D6)", () => {
  it("round-trips the id", () => {
    const t = screenLinkToken(42, KEY)
    expect(t).toMatch(/^42\.[A-Za-z0-9_-]{43}$/)
    expect(verifyScreenLinkToken(t, KEY)).toBe(42)
  })

  it("refuses another key, a changed id, a changed MAC, junk and no key", () => {
    const t = screenLinkToken(42, KEY)
    expect(verifyScreenLinkToken(t, "x".repeat(43))).toBeNull()
    expect(verifyScreenLinkToken(t.replace(/^42/, "43"), KEY)).toBeNull()
    expect(verifyScreenLinkToken(`${t.slice(0, -1)}${t.endsWith("A") ? "B" : "A"}`, KEY)).toBeNull()
    expect(verifyScreenLinkToken("42", KEY)).toBeNull()
    expect(verifyScreenLinkToken("0.abc", KEY)).toBeNull()
    expect(verifyScreenLinkToken(42, KEY)).toBeNull()
    expect(verifyScreenLinkToken(t, null)).toBeNull()
  })

  it("will not sign a bad id", () => {
    expect(() => screenLinkToken(0, KEY)).toThrow()
    expect(() => screenLinkToken(1.5, KEY)).toThrow()
  })
})

describe("screenLinkState", () => {
  const now = new Date("2026-12-10T00:00:00Z")
  it("is revoked, expired or active", () => {
    expect(screenLinkState({ revokedAt: "2026-12-01 00:00:00+00", expiresAt: null }, now)).toBe("revoked")
    expect(screenLinkState({ revokedAt: null, expiresAt: "2026-12-09 23:59:59+00" }, now)).toBe("expired")
    expect(screenLinkState({ revokedAt: null, expiresAt: "2026-12-11 00:00:00+00" }, now)).toBe("active")
    expect(screenLinkState({ revokedAt: null, expiresAt: null }, now)).toBe("active")
  })
})

describe("isScreenLinkPath", () => {
  it("passes only the screen page and its feed", () => {
    expect(isScreenLinkPath("/screen/1.abc")).toBe(true)
    expect(isScreenLinkPath("/api/screen/1.abc/feed")).toBe(true)
    expect(isScreenLinkPath("/screen")).toBe(false)
    expect(isScreenLinkPath("/screen/1.abc/x")).toBe(false)
    expect(isScreenLinkPath("/api/screen/1.abc")).toBe(false)
    expect(isScreenLinkPath("/api/screen/1.abc/feed/x")).toBe(false)
    expect(isScreenLinkPath("/admin/screen-links")).toBe(false)
  })
})
