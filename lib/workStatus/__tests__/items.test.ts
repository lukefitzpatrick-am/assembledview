import { describe, expect, it } from "vitest"

import { isDone, mergeItem, parseWorkStatusPayload, type IncomingItem, type StoredItem } from "@/lib/workStatus/items"

const TODAY = "2026-12-15"

function incoming(over: Partial<IncomingItem> = {}): IncomingItem {
  const [item] = parseWorkStatusPayload({ items: [{ key: "patch:m1", kind: "fix", title: "Pacing shows $0", step: 3 }] })
  return { ...item!, ...over }
}

function stored(over: Partial<StoredItem> = {}): StoredItem {
  return { key: "patch:m1", step: 3, liveOn: null, hidden: true, titleOverride: "Better", nextStepOverride: "Soon", ...over }
}

describe("parseWorkStatusPayload", () => {
  it("reads a full item and tidies text and emails", () => {
    const [item] = parseWorkStatusPayload({
      items: [
        {
          key: "feature:pacing-redesign",
          kind: "feature",
          title: "  New   pacing  ",
          step: 4,
          raised_by: "Luke",
          raised_by_emails: [" Luke@Example.com ", "nope", 3],
          raised_on: "2026-12-08",
          history: [{ on: "2026-12-08", text: "Asked for" }],
        },
      ],
    })
    expect(item!.title).toBe("New pacing")
    expect(item!.raisedByEmails).toEqual(["luke@example.com"])
    expect(item!.history).toEqual([{ on: "2026-12-08", text: "Asked for" }])
    expect(item!.onHold).toBe(false)
  })

  it.each([
    [{}, "body must be"],
    [{ items: [{ key: "bad key", kind: "fix", title: "x", step: 1 }] }, "items[0]: key"],
    [{ items: [{ key: "patch:a", kind: "bug", title: "x", step: 1 }] }, "kind"],
    [{ items: [{ key: "patch:a", kind: "fix", title: " ", step: 1 }] }, "title"],
    [{ items: [{ key: "patch:a", kind: "fix", title: "x", step: 6 }] }, "step"],
    [{ items: [{ key: "patch:a", kind: "fix", title: "x", step: 1, raised_on: "15/12/2026" }] }, "YYYY-MM-DD"],
    [{ items: [{ key: "patch:a", kind: "fix", title: "x", step: 1 }, { key: "patch:a", kind: "fix", title: "y", step: 1 }] }, "duplicate"],
    [{ items: Array.from({ length: 301 }, (_, i) => ({ key: `patch:${i}`, kind: "fix", title: "x", step: 1 })) }, "at most"],
  ])("rejects %#", (body, message) => {
    expect(() => parseWorkStatusPayload(body)).toThrow(message)
  })
})

describe("mergeItem", () => {
  it("keeps the admin's hide and rewording while the step is the same", () => {
    const row = mergeItem(incoming(), stored(), TODAY)
    expect(row).toMatchObject({ stepChanged: false, hidden: true, titleOverride: "Better", nextStepOverride: "Soon", wentLive: false })
  })

  it("clears them when the step changes", () => {
    const row = mergeItem(incoming({ step: 4 }), stored(), TODAY)
    expect(row).toMatchObject({ stepChanged: true, hidden: false, titleOverride: null, nextStepOverride: null, liveOn: null })
  })

  it("stamps live_on and flags the move when an item goes Live", () => {
    expect(mergeItem(incoming({ step: 5 }), stored(), TODAY)).toMatchObject({ liveOn: TODAY, wentLive: true })
  })

  it("keeps the first live date and sends no second notice", () => {
    expect(mergeItem(incoming({ step: 5 }), stored({ step: 5, liveOn: "2026-12-01" }), TODAY)).toMatchObject({
      liveOn: "2026-12-01",
      wentLive: false,
    })
  })

  it("a new item already Live gets a date but no notice", () => {
    expect(mergeItem(incoming({ step: 5 }), undefined, TODAY)).toMatchObject({ liveOn: TODAY, wentLive: false, stepChanged: true })
  })
})

describe("isDone", () => {
  it("moves Live items to Done after 30 days", () => {
    expect(isDone(5, "2026-11-15", TODAY)).toBe(false)
    expect(isDone(5, "2026-11-14", TODAY)).toBe(true)
    expect(isDone(4, "2026-01-01", TODAY)).toBe(false)
  })
})
