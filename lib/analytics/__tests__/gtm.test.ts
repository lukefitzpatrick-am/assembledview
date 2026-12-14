import { describe, expect, it } from "vitest"

import { GTM_CONTAINER_ID, gtmContainerFor } from "../gtm"

const PROD = { VERCEL_ENV: "production" }

describe("gtmContainerFor", () => {
  it("loads for an admin on production", () => {
    expect(gtmContainerFor({ roles: ["admin"], inClientView: false }, PROD)).toBe(GTM_CONTAINER_ID)
  })

  it("never loads for a client, a client view or no session", () => {
    expect(gtmContainerFor({ roles: ["client"], inClientView: false }, PROD)).toBeNull()
    expect(gtmContainerFor({ roles: ["admin", "client"], inClientView: false }, PROD)).toBeNull()
    expect(gtmContainerFor({ roles: ["admin"], inClientView: true }, PROD)).toBeNull()
    expect(gtmContainerFor({ roles: [], inClientView: false }, PROD)).toBeNull()
    expect(gtmContainerFor({ roles: null, inClientView: false }, PROD)).toBeNull()
  })

  it("never loads on a preview deploy or localhost", () => {
    expect(gtmContainerFor({ roles: ["admin"], inClientView: false }, { VERCEL_ENV: "preview" })).toBeNull()
    expect(gtmContainerFor({ roles: ["admin"], inClientView: false }, {})).toBeNull()
  })
})
