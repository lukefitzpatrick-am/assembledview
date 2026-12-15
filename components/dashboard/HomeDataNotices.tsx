"use client"

import { useEffect, useState } from "react"
import Link from "next/link"

import { clientFeatureOn } from "@/lib/features/client"
import type { StartedStillPlanned } from "@/lib/dataQuality/sources.server"

type Notices = { missing?: { label: string }[]; startedPlanned?: StartedStillPlanned[] }

const LINK = "text-sm font-semibold text-foreground underline-offset-4 hover:underline"
/** Named in the note up to this many; more shows the count. */
const NAMED = 3
const LOAD_TIMEOUT_MS = 20_000

/**
 * Home notes from Data quality, on both homes (admins only, like the route):
 * sources missing today (Q452) and published plans started but still Planned
 * (Luke 15 Dec). Fetched once; no answer in 20s, a failure or nothing to say
 * shows nothing, so the home never waits on it.
 */
export function HomeDataNotices() {
  const [data, setData] = useState<Notices | null>(null)
  const on = clientFeatureOn("data_quality_queue")
  useEffect(() => {
    if (!on) return
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), LOAD_TIMEOUT_MS)
    fetch("/api/data-quality/missing", { credentials: "include", signal: stop.signal })
      .then(async (r) => (r.ok ? setData((await r.json()) as Notices) : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [on])

  const missing = data?.missing ?? []
  const started = data?.startedPlanned ?? []
  if (!missing.length && !started.length) return null
  const planName = (p: StartedStillPlanned) => [p.clientName, p.campaignName].filter(Boolean).join(" · ") || p.mbaNumber
  return (
    <>
      {missing.length ? (
        // Q452: missing data only (a source that did not sync while a live plan line expects it).
        <p role="note" className="rounded-card border border-border bg-tone-critical-bg px-4 py-3 text-sm text-foreground">
          Missing data today: {missing.map((m) => m.label).join(", ")}.{" "}
          <Link href="/data-quality/sources" className={LINK}>
            Check data sources
          </Link>
        </p>
      ) : null}
      {started.length ? (
        <p role="note" className="rounded-card border border-border bg-tone-attention-bg px-4 py-3 text-sm text-foreground">
          {started.length <= NAMED
            ? `Started but still marked Planned, so not paced: ${started.map(planName).join(", ")}.`
            : `${started.length} plans have started but are still marked Planned, so they are not paced.`}{" "}
          <Link href="/data-quality/sources" className={LINK}>
            See the plans
          </Link>
        </p>
      ) : null}
    </>
  )
}
