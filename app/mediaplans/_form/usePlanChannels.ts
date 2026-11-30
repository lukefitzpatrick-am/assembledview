import { useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from "react"
import type { BillingBurst } from "@/lib/billing/types"
import type { LineItem } from "@/lib/generateMediaPlan"
import { PLAN_CHANNEL_KEYS, type PlanChannelKey, type PlanChannelRecord } from "./planChannels"

/** A container's media line rows, as it reports them (shapes differ per channel). */
type MediaLineRow = Record<string, unknown>

type ChannelData = {
  total: number
  feeTotal: number
  bursts: BillingBurst[]
  items: LineItem[]
  mediaLineItems: MediaLineRow[]
}

type Setter<T> = (next: SetStateAction<T>) => void

export type PlanChannel = ChannelData & {
  setTotal: Setter<number>
  setFeeTotal: Setter<number>
  setBursts: Setter<BillingBurst[]>
  setItems: Setter<LineItem[]>
  setMediaLineItems: Setter<MediaLineRow[]>
  /** Container callbacks. Each writes and marks only on a change by content. */
  onTotalChange: (totalMedia: number, totalFee: number) => void
  onBurstsChange: (bursts: BillingBurst[]) => void
  onItemsChange: (items: LineItem[]) => void
  onMediaLineItemsChange: (lineItems: MediaLineRow[]) => void
}

/** How each page marks the plan when a container reports a change. */
export type PlanChannelMarks = {
  totalChanged: () => void
  itemsChanged: (key: PlanChannelKey) => void
  /** Every media lines callback; `changed` is false when the lines are the same by content. */
  mediaLinesReported: (key: PlanChannelKey, changed: boolean) => void
  /** Create only: bursts arrive with string amounts (`mode` difference kept from B52). */
  normalizeBursts?: (bursts: BillingBurst[]) => BillingBurst[]
}

const EMPTY: ChannelData = { total: 0, feeTotal: 0, bursts: [], items: [], mediaLineItems: [] }

/** Same value: identity, else equal by content (as edit's setIfChanged compared). */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

/**
 * Both plan pages' per-channel state (S3 batch 3, V19 A names): media and fee
 * totals, bursts, line items and media line items for every channel, with the
 * container callbacks. One record, so a channel's arrays keep their identity
 * while another channel changes.
 */
export function usePlanChannels(marks: PlanChannelMarks): PlanChannelRecord<PlanChannel> {
  const [data, setData] = useState<PlanChannelRecord<ChannelData>>(
    () => Object.fromEntries(PLAN_CHANNEL_KEYS.map((k) => [k, EMPTY])) as PlanChannelRecord<ChannelData>
  )
  // Every write goes through `latest` first, so a callback compares against
  // the newest value even before React renders it (no impure updaters).
  const latest = useRef(data)
  const marksRef = useRef(marks)
  useLayoutEffect(() => {
    marksRef.current = marks
  })

  // Built once (not useMemo, which React may drop): containers list these callbacks in effect deps.
  const [api] = useState(() => {
    const write = <F extends keyof ChannelData>(key: PlanChannelKey, field: F, value: ChannelData[F]) => {
      if (Object.is(latest.current[key][field], value)) return
      latest.current = { ...latest.current, [key]: { ...latest.current[key], [field]: value } }
      setData(latest.current)
    }
    const setter =
      <F extends keyof ChannelData>(key: PlanChannelKey, field: F): Setter<ChannelData[F]> =>
      (next) =>
        write(
          key,
          field,
          typeof next === "function"
            ? (next as (p: ChannelData[F]) => ChannelData[F])(latest.current[key][field])
            : next
        )
    return Object.fromEntries(
      PLAN_CHANNEL_KEYS.map((key) => [
        key,
        {
          setTotal: setter(key, "total"),
          setFeeTotal: setter(key, "feeTotal"),
          setBursts: setter(key, "bursts"),
          setItems: setter(key, "items"),
          setMediaLineItems: setter(key, "mediaLineItems"),
          onTotalChange: (totalMedia: number, totalFee: number) => {
            const cur = latest.current[key]
            if (Object.is(cur.total, totalMedia) && Object.is(cur.feeTotal, totalFee)) return
            write(key, "total", totalMedia)
            write(key, "feeTotal", totalFee)
            marksRef.current.totalChanged()
          },
          onBurstsChange: (bursts: BillingBurst[]) => {
            const next = marksRef.current.normalizeBursts?.(bursts) ?? bursts
            if (same(latest.current[key].bursts, next)) return
            write(key, "bursts", next)
          },
          onItemsChange: (items: LineItem[]) => {
            if (same(latest.current[key].items, items)) return
            write(key, "items", items)
            marksRef.current.itemsChanged(key)
          },
          onMediaLineItemsChange: (lineItems: MediaLineRow[]) => {
            const changed = !same(latest.current[key].mediaLineItems, lineItems)
            if (changed) write(key, "mediaLineItems", lineItems)
            marksRef.current.mediaLinesReported(key, changed)
          },
        },
      ])
    ) as PlanChannelRecord<Omit<PlanChannel, keyof ChannelData>>
  })

  return useMemo(
    () =>
      Object.fromEntries(
        PLAN_CHANNEL_KEYS.map((key) => [key, { ...data[key], ...api[key] }])
      ) as PlanChannelRecord<PlanChannel>,
    [data, api]
  )
}
