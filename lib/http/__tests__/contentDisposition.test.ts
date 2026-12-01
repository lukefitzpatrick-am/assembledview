import { describe, expect, it } from "vitest"

import { contentDisposition } from "../contentDisposition"

describe("contentDisposition", () => {
  it("builds a header a Headers object accepts for any filename", () => {
    for (const name of ["plan.xlsx", "créative 東京.png", 'a"b\\c.pdf', "line\r\nX-Evil: 1.pdf"]) {
      const value = contentDisposition("attachment", name)
      expect(() => new Headers({ "Content-Disposition": value })).not.toThrow()
      expect(value).not.toMatch(/[\r\n]/)
    }
  })

  it("keeps an ASCII fallback and the full UTF-8 name", () => {
    expect(contentDisposition("inline", "東京.png")).toBe(
      `inline; filename="__.png"; filename*=UTF-8''%E6%9D%B1%E4%BA%AC.png`,
    )
  })

  it("never lets a quote or backslash end the quoted fallback", () => {
    expect(contentDisposition("attachment", 'a"b\\c.pdf')).toMatch(/^attachment; filename="a_b_c\.pdf"; /)
  })

  it("encodes characters RFC 5987 does not allow raw", () => {
    expect(contentDisposition("attachment", "it's (1)*.pdf")).toContain("filename*=UTF-8''it%27s%20%281%29%2A.pdf")
  })

  it("does not throw on a broken UTF-16 name", () => {
    expect(() => contentDisposition("attachment", "a\uD800b.pdf")).not.toThrow()
    expect(contentDisposition("attachment", "a\uD800b.pdf")).toContain("filename*=UTF-8''a%EF%BF%BDb.pdf")
  })

  it("falls back to a default name when empty", () => {
    expect(contentDisposition("attachment", "  ")).toBe(`attachment; filename="download"; filename*=UTF-8''download`)
  })
})
