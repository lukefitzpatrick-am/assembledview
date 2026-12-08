"use client"

import { useEffect, useMemo, useState } from "react"

type MyCampaignsResponse = {
  mbas: string[]
  followed: number
  owned: number
  followsReady: boolean
}

const STORE_KEY = "pacing.myCampaigns"
let load: Promise<MyCampaignsResponse | null> | null = null

function loadMine(): Promise<MyCampaignsResponse | null> {
  load ??= fetch("/api/pacing/my-campaigns", { credentials: "include" })
    .then(async (r) =>
      r.ok ? ((await r.json()) as MyCampaignsResponse) : null,
    )
    .catch(() => null)
  return load
}

function readChoice(): "mine" | "all" | null {
  try {
    const v = window.localStorage.getItem(STORE_KEY)
    return v === "mine" || v === "all" ? v : null
  } catch {
    return null
  }
}

/**
 * My campaigns (Q152): followed plus owned. Staff only. Starts on My
 * campaigns when the person has any, else All; the choice sticks on this
 * device for Today and All live lines alike.
 */
export function useMyCampaigns(enabled: boolean) {
  const [mine, setMine] = useState<MyCampaignsResponse | null>(null)
  const [choice, setChoice] = useState<"mine" | "all" | null>(null)

  useEffect(() => {
    if (!enabled) return
    setChoice(readChoice())
    let cancelled = false
    loadMine().then((json) => {
      if (!cancelled) setMine(json)
    })
    return () => {
      cancelled = true
    }
  }, [enabled])

  const mbas = useMemo(() => new Set(mine?.mbas ?? []), [mine])
  const available = enabled && mbas.size > 0
  const on = available && (choice ?? "mine") === "mine"

  return useMemo(
    () => ({
      available,
      on,
      count: mbas.size,
      set: (next: "mine" | "all") => {
        setChoice(next)
        try {
          window.localStorage.setItem(STORE_KEY, next)
        } catch {
          // Private mode: the choice lasts this visit.
        }
      },
      /** True when the line's campaign is in view: always with the toggle off. */
      shows: (mba: string) => !on || mbas.has(mba.toLowerCase()),
    }),
    [available, on, mbas],
  )
}
