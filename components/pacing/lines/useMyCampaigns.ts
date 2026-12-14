"use client"

import { useEffect, useMemo, useState } from "react"

type MyCampaignsResponse = {
  mbas: string[]
  followed: number
  owned: number
  sameClient?: number
  followsReady: boolean
}

const STORE_KEY = "pacing.myCampaigns"
// The toggle lives in Pacing's top bar; the pages read the same choice. One event keeps them in step.
const CHANGE_EVENT = "pacing:my-campaigns"
// One load shared by the Pacing views for 2 minutes, so a campaign
// followed on the plan page shows up soon without a reload. A failure is not kept.
const LOAD_TTL_MS = 2 * 60_000
let load: { at: number; p: Promise<MyCampaignsResponse | null> } | null = null

function loadMine(): Promise<MyCampaignsResponse | null> {
  if (load && Date.now() - load.at < LOAD_TTL_MS) return load.p
  // A slow read must not hold the Campaigns list or Pacing: after 8s it settles to All.
  const p = fetch("/api/pacing/my-campaigns", { credentials: "include", signal: AbortSignal.timeout(8000) })
    .then(async (r) => (r.ok ? ((await r.json()) as MyCampaignsResponse) : null))
    .catch(() => null)
  const entry = { at: Date.now(), p }
  load = entry
  void p.then((json) => {
    if (json === null && load === entry) load = null
  })
  return p
}

function readChoice(): "mine" | "all" | null {
  try {
    const v = window.sessionStorage.getItem(STORE_KEY)
    return v === "mine" || v === "all" ? v : null
  } catch {
    return null
  }
}

/**
 * My campaigns (Q152): followed plus owned, plus the other published campaigns
 * of those clients (Luke, 14 Dec). Staff only. Every Pacing view
 * opens on Mine when the person has any (Luke, 9 Dec), else All. Choosing
 * All lasts this visit (session storage), for Today, All lines, By channel
 * and Campaigns alike; the next visit opens on Mine again.
 */
export function useMyCampaigns(enabled: boolean) {
  const [mine, setMine] = useState<MyCampaignsResponse | null>(null)
  const [choice, setChoice] = useState<"mine" | "all" | null>(null)
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (!enabled) return
    setChoice(readChoice())
    const sync = (e: Event) => setChoice((e as CustomEvent<"mine" | "all">).detail)
    window.addEventListener(CHANGE_EVENT, sync)
    let cancelled = false
    loadMine().then((json) => {
      if (cancelled) return
      setMine(json)
      setSettled(true)
    })
    return () => {
      cancelled = true
      window.removeEventListener(CHANGE_EVENT, sync)
    }
  }, [enabled])

  const mbas = useMemo(() => new Set(mine?.mbas ?? []), [mine])
  const available = enabled && mbas.size > 0
  // Loaded, and this person follows or owns nothing: every view shows all, with a hint.
  const empty = enabled && mine != null && mbas.size === 0
  // Pages wait for this before drawing, so Mine never flashes All first. A failed load settles to All.
  const ready = !enabled || settled
  const on = available && (choice ?? "mine") === "mine"

  return useMemo(
    () => ({
      available,
      empty,
      ready,
      on,
      count: mbas.size,
      set: (next: "mine" | "all") => {
        setChoice(next)
        try {
          window.sessionStorage.setItem(STORE_KEY, next)
        } catch {
          // Private mode: the choice lasts this visit.
        }
        window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: next }))
      },
      /** True when the line's campaign is in view: always with the toggle off. */
      shows: (mba: string) => !on || mbas.has(mba.toLowerCase()),
    }),
    [available, empty, ready, on, mbas],
  )
}
