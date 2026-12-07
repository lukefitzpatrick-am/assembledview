/**
 * Follow a campaign (0138): the star states screen readers hear, and the
 * save call. @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

const toast = vi.hoisted(() => vi.fn())
vi.mock("@/components/ui/use-toast", () => ({ toast }))

import { FollowCampaignButton, otherFollowersLine, saveCampaignFollow } from "../FollowCampaignButton"

afterEach(() => {
  vi.unstubAllGlobals()
  toast.mockReset()
})

describe("FollowCampaignButton", () => {
  it("shows nothing until it knows the state", () => {
    expect(renderToStaticMarkup(<FollowCampaignButton mbaNumber="acme001" />)).toBe("")
  })

  it("keeps the name Follow; aria-pressed carries the state", () => {
    const off = renderToStaticMarkup(<FollowCampaignButton mbaNumber="acme001" following={false} />)
    expect(off).toContain('aria-pressed="false"')
    expect(off).toContain(">Follow<")
    const on = renderToStaticMarkup(<FollowCampaignButton mbaNumber="acme001" following />)
    expect(on).toContain('aria-pressed="true"')
    expect(on).toContain(">Follow<")
  })

  it("icon only still has a name", () => {
    const html = renderToStaticMarkup(<FollowCampaignButton mbaNumber="acme001" following iconOnly />)
    expect(html).toContain('aria-label="Follow acme001"')
    expect(html).toContain('aria-pressed="true"')
  })
})

describe("otherFollowersLine", () => {
  it("names everyone but me", () => {
    expect(otherFollowersLine(["me@am.au"], "me@am.au")).toBeNull()
    expect(otherFollowersLine(["me@am.au", "mia.wong@am.au"], "me@am.au")).toBe("Also following: Mia Wong")
    expect(otherFollowersLine(["a.b@am.au", "c.d@am.au", "me@am.au"], "me@am.au")).toBe("Also following: A B and C D")
    expect(otherFollowersLine(["a.b@am.au", "c.d@am.au", "e.f@am.au"], null)).toBe("Also following: A B, C D and E F")
  })
})

describe("saveCampaignFollow", () => {
  it("PUTs to follow and DELETEs to unfollow", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await saveCampaignFollow("acme001", true)).toBe(true)
    expect(await saveCampaignFollow("acme001", false)).toBe(true)
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1]?.method])).toEqual([
      ["/api/mediaplans/mba/acme001/follow", "PUT"],
      ["/api/mediaplans/mba/acme001/follow", "DELETE"],
    ])
    expect(toast).not.toHaveBeenCalled()
  })

  it("says why when it fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Following campaigns needs a database update (0138)." }), { status: 503 })))
    expect(await saveCampaignFollow("acme001", true)).toBe(false)
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Not followed", description: expect.stringContaining("0138") }))
  })
})
