import { describe, expect, it } from "vitest"

import { GTM_CONTAINER_ID, gtmContainerFor } from "../gtm"

describe("gtmContainerFor", () => {
  it("loads on production", () => {
    expect(gtmContainerFor({ VERCEL_ENV: "production" })).toBe(GTM_CONTAINER_ID)
  })

  it("never loads on a preview deploy or localhost", () => {
    expect(gtmContainerFor({ VERCEL_ENV: "preview" })).toBeNull()
    expect(gtmContainerFor({})).toBeNull()
  })
})
