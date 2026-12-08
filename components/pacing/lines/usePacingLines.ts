"use client"

import { useEffect, useMemo, useState } from "react"
import { applyPacingRowFilters, isPacingClientFilterUnresolved } from "@/lib/pacing/filters/applyPacingRowFilters"
import type { PacingFilterStatusBand } from "@/lib/pacing/pacingFilters"
import type { PacingLine, PacingLinesResponse } from "@/lib/pacing/lines/types"
import { usePacingClientIdToNameMap } from "@/lib/pacing/usePacingClientIdToNameMap"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { CHANNEL_LABEL } from "./LineParts"

const STATUS_BAND: Record<PacingLine["pace"], PacingFilterStatusBand> = {
  behind: "behind",
  on_track: "on-track",
  ahead: "ahead",
  over_pacing: "over-pacing",
  no_data: "no-data",
}

// shortcut: one in-memory copy per view day for 10 minutes so Today and All
// live lines share a load. Upgrade to a stored daily build if the first load is slow.
const LOAD_TTL_MS = 10 * 60_000
const loads = new Map<string, { at: number; p: Promise<PacingLinesResponse> }>()

function loadLines(asOfDate: string): Promise<PacingLinesResponse> {
  const cached = loads.get(asOfDate)
  if (cached && Date.now() - cached.at < LOAD_TTL_MS) return cached.p
  const qs = new URLSearchParams({ asOfDate })
  const p = fetch(`/api/pacing/lines?${qs}`, { credentials: "include" }).then(async (r) => {
    if (!r.ok) {
      const body = (await r.json().catch(() => null)) as { error?: string; detail?: string } | null
      throw new Error(body?.detail || body?.error || `HTTP ${r.status}`)
    }
    return (await r.json()) as PacingLinesResponse
  })
  loads.set(asOfDate, { at: Date.now(), p })
  p.catch(() => loads.delete(asOfDate))
  return p
}

/** Lines for the toolbar's view day, with the toolbar's client, channel, status and search filters applied. */
export function usePacingLines() {
  const filters = usePacingFilterStore((s) => s.filters)
  const { map: clientIdToName, settled: clientMapSettled } = usePacingClientIdToNameMap()
  const [data, setData] = useState<PacingLinesResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setError(null)
    setData(null)
    loadLines(filters.as_of_date)
      .then((json) => {
        if (!cancelled) setData(json)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      cancelled = true
    }
  }, [filters.as_of_date, attempt])

  const lines = useMemo(() => {
    if (!data) return []
    return applyPacingRowFilters(
      data.lines,
      {
        client_ids: filters.client_ids,
        media_types: filters.media_types,
        statuses: filters.statuses,
        search: filters.search,
      },
      {
        clientName: (line) => line.client,
        mediaType: (line) => line.mediaType,
        status: (line) => STATUS_BAND[line.pace],
        searchText: (line) =>
          [line.client, line.campaignName, line.mba, line.lineItemId, line.platform, CHANNEL_LABEL[line.channel], line.targeting].join(" "),
      },
      clientIdToName,
    )
  }, [data, filters.client_ids, filters.media_types, filters.statuses, filters.search, clientIdToName])

  const clientFilterPending = filters.client_ids.length > 0 && !clientMapSettled
  const clientFilterUnresolved = clientMapSettled && isPacingClientFilterUnresolved(filters.client_ids, clientIdToName)

  return {
    data,
    lines,
    error,
    retry: () => setAttempt((n) => n + 1),
    clientFilterPending,
    clientFilterUnresolved,
  }
}
