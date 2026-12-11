"use client"

/**
 * The office wall screen (wall screen discovery, D1 to D6). Plays the slides
 * on a 1920x1080 stage scaled to the screen, polls the feed every five
 * minutes, keeps the last good snapshot when the network drops, reloads once
 * a day at 4am, and hides the cursor. No controls: it runs on a kiosk.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { ScreenFooter, buildScreenSlides } from "@/components/screen/ScreenSlides"
import { BUSINESS_TZ, melbourneParts } from "@/lib/dates/melbourne"
import type { ScreenSnapshot } from "@/lib/screen/types"
import { cn } from "@/lib/utils"

const SLIDE_MS = 12_000
const POLL_MS = 5 * 60_000
/** A snapshot older than this is labelled with its date and time. */
const STALE_MS = 2 * 60 * 60_000

const GROUND = { ink: "bg-am-ink text-am-white", white: "bg-am-white text-am-ink", sand: "bg-am-sand text-am-ink" } as const

function updatedLabel(builtAt: string, now: number): string {
  const t = Date.parse(builtAt)
  if (!Number.isFinite(t)) return ""
  const zone = { timeZone: BUSINESS_TZ } as const
  const time = new Intl.DateTimeFormat("en-AU", { ...zone, hour: "numeric", minute: "2-digit" }).format(t).replace(" ", "")
  if (now - t < STALE_MS) return `Updated ${time}`
  const day = new Intl.DateTimeFormat("en-AU", { ...zone, day: "numeric", month: "short" }).format(t)
  return `Last updated ${day}, ${time}`
}

export function WallScreen({ token, initial }: { token: string; initial: ScreenSnapshot | null }) {
  const [snapshot, setSnapshot] = useState(initial)
  const [ended, setEnded] = useState(false)
  const [index, setIndex] = useState(0)
  const [scale, setScale] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const frame = useRef<HTMLDivElement>(null)
  const loadedAt = useRef(Date.now())

  const slides = useMemo(
    () => (snapshot ? buildScreenSlides(snapshot, `/api/screen/${encodeURIComponent(token)}/creative`) : []),
    [snapshot, token],
  )
  const current = slides.length > 0 ? slides[index % slides.length]! : null

  useEffect(() => {
    const el = frame.current
    if (!el) return
    const fit = () => setScale(Math.min(el.clientWidth / 1920, el.clientHeight / 1080))
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    fit()
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (slides.length < 2) return
    const timer = setInterval(() => setIndex((i) => (i + 1) % slides.length), SLIDE_MS)
    return () => clearInterval(timer)
  }, [slides.length])

  /** True when the feed answered 200. Offline or paused keeps the last loop. */
  const poll = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`/api/screen/${encodeURIComponent(token)}/feed`, { cache: "no-store" })
      if (res.status === 404) {
        setEnded(true)
        return false
      }
      if (!res.ok) return false
      const body = (await res.json()) as { snapshot: ScreenSnapshot | null }
      if (body.snapshot) setSnapshot(body.snapshot)
      setEnded(false)
      return true
    } catch {
      return false
    }
  }, [token])

  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now()
      setNow(t)
      void poll().then((ok) => {
        // Daily fresh start in the Melbourne 4am hour, only when the server is
        // reachable, so a reload never strands the TV on a browser error page.
        if (ok && melbourneParts(t).hour === 4 && t - loadedAt.current > 60 * 60_000) window.location.reload()
      })
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [poll])

  return (
    <div ref={frame} className="fixed inset-0 cursor-none overflow-hidden bg-am-ink" aria-live="off">
      <style>{"@keyframes screen-marquee{to{transform:translateX(-50%)}}"}</style>
      {scale > 0 ? (
        <div
          className="absolute left-1/2 top-1/2 h-[1080px] w-[1920px] origin-center"
          style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
        >
          {ended || !current ? (
            <div className="absolute inset-0 grid place-items-center bg-am-ink px-[120px] text-center text-am-white">
              <div>
                <h1 className="m-0 text-[72px] font-extrabold leading-[1.05]">
                  {ended ? "This screen link is no longer active." : "The first snapshot is on its way."}
                </h1>
                <p className="mt-6 text-[30px] text-am-muted-on-black">
                  {ended ? "Ask an admin for a new link on Admin > Wall screen links." : "It builds every 15 minutes from 6am to 8pm."}
                </p>
              </div>
            </div>
          ) : (
            <section
              key={current.key}
              className={cn("absolute inset-0 overflow-hidden px-[120px] pb-[120px] pt-24 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-700", GROUND[current.ground])}
            >
              {current.body}
              <ScreenFooter
                ground={current.ground}
                source={current.source}
                index={index % slides.length}
                total={slides.length}
                updated={snapshot ? updatedLabel(snapshot.builtAt, now) : ""}
              />
            </section>
          )}
        </div>
      ) : null}
    </div>
  )
}
