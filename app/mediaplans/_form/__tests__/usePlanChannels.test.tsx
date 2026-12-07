/**
 * S3 batch 3: both plan pages' per-channel state and container callbacks.
 *
 * @vitest-environment jsdom
 */
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import type { BillingBurst } from "@/lib/billing/types"
import { usePlanChannels, type PlanChannelMarks } from "../usePlanChannels"

type Channels = ReturnType<typeof usePlanChannels>

let container: HTMLDivElement
let root: Root
let channels: Channels
let renders = 0
const log: string[] = []

function mount(marks: Partial<PlanChannelMarks> = {}) {
  const full: PlanChannelMarks = {
    totalChanged: () => log.push("total"),
    itemsChanged: (key) => log.push(`items:${key}`),
    mediaLinesReported: (key, changed) => log.push(`lines:${key}:${changed}`),
    ...marks,
  }
  function Probe() {
    channels = usePlanChannels(full)
    renders++
    return null
  }
  act(() => root.render(<Probe />))
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  log.length = 0
  renders = 0
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("usePlanChannels", () => {
  it("starts every channel empty", () => {
    mount()
    expect(channels.television).toMatchObject({ total: 0, feeTotal: 0, bursts: [], items: [], mediaLineItems: [] })
    expect(Object.keys(channels)).toHaveLength(20)
  })

  it("a total marks once per real change, and two channels in one tick each mark", () => {
    mount()
    act(() => {
      channels.television.onTotalChange(100, 10)
      channels.radio.onTotalChange(50, 5)
      channels.television.onTotalChange(100, 10)
    })
    expect(log).toEqual(["total", "total"])
    expect(channels.television.total).toBe(100)
    expect(channels.television.feeTotal).toBe(10)
    expect(channels.radio.total).toBe(50)
  })

  it("items mark only when the array changes", () => {
    mount()
    const items = [{ id: "a" }] as never[]
    act(() => {
      channels.search.onItemsChange(items)
      channels.search.onItemsChange(items)
    })
    expect(log).toEqual(["items:search"])
  })

  it("every media lines callback is reported, with whether it changed", () => {
    mount()
    const lines = [{ line_item_id: "x" }]
    act(() => {
      channels.ooh.onMediaLineItemsChange(lines)
      channels.ooh.onMediaLineItemsChange(lines)
    })
    expect(log).toEqual(["lines:ooh:true", "lines:ooh:false"])
    expect(channels.ooh.mediaLineItems).toBe(lines)
  })

  it("bursts are normalised when the page asks and skipped when equal by value", () => {
    mount({ normalizeBursts: (b) => b.map((x) => ({ ...x, mediaAmount: Number(x.mediaAmount) })) })
    const raw = [{ mediaAmount: "5" }] as unknown as BillingBurst[]
    act(() => channels.cinema.onBurstsChange(raw))
    const first = channels.cinema.bursts
    expect(first[0]!.mediaAmount).toBe(5)
    act(() => channels.cinema.onBurstsChange([{ mediaAmount: "5" }] as unknown as BillingBurst[]))
    expect(channels.cinema.bursts).toBe(first)
  })

  it("functional setters compose before a render, and a callback sees the set value", () => {
    mount()
    const lines = [{ id: 1 }]
    act(() => {
      channels.radio.setTotal((n) => n + 1)
      channels.radio.setTotal((n) => n + 1)
      channels.radio.setMediaLineItems(lines)
      channels.radio.onMediaLineItemsChange(lines)
    })
    expect(channels.radio.total).toBe(2)
    expect(log).toEqual(["lines:radio:false"])
  })

  it("a change on one channel keeps the other channels' arrays and callbacks", () => {
    mount()
    const tvLines = channels.television.mediaLineItems
    const onTv = channels.television.onTotalChange
    act(() => channels.radio.onMediaLineItemsChange([{ id: 2 }]))
    expect(channels.television.mediaLineItems).toBe(tvLines)
    expect(channels.television.onTotalChange).toBe(onTv)
  })

  it("an unchanged callback does not render", () => {
    mount()
    const before = renders
    act(() => channels.bvod.onTotalChange(0, 0))
    expect(renders).toBe(before)
  })
})

describe("usePlanChannels: content compare (edit's old setIfChanged rule)", () => {
  it("a new array with the same content neither writes nor marks", () => {
    mount()
    act(() => {
      channels.radio.onItemsChange([{ id: "a" }] as never[])
      channels.radio.onMediaLineItemsChange([{ id: 1 }])
    })
    const items = channels.radio.items
    const lines = channels.radio.mediaLineItems
    log.length = 0
    act(() => {
      channels.radio.onItemsChange([{ id: "a" }] as never[])
      channels.radio.onMediaLineItemsChange([{ id: 1 }])
    })
    expect(channels.radio.items).toBe(items)
    expect(channels.radio.mediaLineItems).toBe(lines)
    expect(log).toEqual(["lines:radio:false"])
  })

  it("a NaN total marks once, not on every call", () => {
    mount()
    act(() => {
      channels.ooh.onTotalChange(NaN, 0)
      channels.ooh.onTotalChange(NaN, 0)
    })
    expect(log).toEqual(["total"])
  })
})
