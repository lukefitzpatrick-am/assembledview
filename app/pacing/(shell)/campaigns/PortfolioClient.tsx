"use client"

import { useDeferredValue, useEffect, useMemo, useState } from "react"
import {
  PacingClientFilterUnavailable,
  PacingFilterCount,
  PacingFilterEmptyState,
} from "@/components/pacing/PacingFilterResultMeta"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { PortfolioCardsBoard } from "@/components/pacing/portfolio/PortfolioCardsBoard"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { countPortfolioRows } from "@/lib/pacing/portfolio/portfolioRowFlags"
import { filterPortfolioRows } from "@/lib/pacing/portfolio/filterPortfolioRows"
import { usePortfolioLayout } from "@/lib/pacing/portfolio/portfolioLayout"
import type { CampaignPacingRow, PortfolioPacingCounts } from "@/lib/pacing/portfolio/types"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { adminCountToLabel } from "@/lib/pacing/countTo"
import {
  pacingFiltersActive,
  usePacingClientIdToNameMap,
} from "@/lib/pacing/usePacingClientIdToNameMap"
import { isPacingClientFilterUnresolved } from "@/lib/pacing/filters/applyPacingRowFilters"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"
import { failureText, readApiError } from "@/lib/http/readApiError"

type ApiShape = {
  asOf: string
  rows: CampaignPacingRow[]
  counts: PortfolioPacingCounts
  generated_at?: string
  /** Last day counted (P1). Absent on rows built before P1. */
  countTo?: string
  stale?: { asOf: string; reason: string }
}

function formatPortfolioDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number)
  if (!year || !month || !day) return isoDate
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)))
}

function formatUpdatedAt(iso: string): string {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: BUSINESS_TZ,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso))
}

export function PortfolioClient({ isStaff = false }: { isStaff?: boolean }) {
  const [data, setData] = useState<ApiShape | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [building, setBuilding] = useState(false)

  const filters = usePacingFilterStore((s) => s.filters)
  const { layout } = usePortfolioLayout()
  const { map: clientIdToName, settled: clientMapSettled } = usePacingClientIdToNameMap()
  const mine = useMyCampaigns(isStaff)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setBuilding(false)
    const qs = new URLSearchParams({
      asOfDate: filters.as_of_date,
      liveOnly: "true",
    })
    fetch(`/api/pacing/portfolio?${qs}`, { credentials: "include" })
      .then(async (r) => {
        if (r.status === 202) {
          if (!cancelled) {
            setBuilding(true)
            setData(null)
          }
          return
        }
        if (!r.ok) throw new Error(failureText(await readApiError(r, "This couldn't load. Try again.")))
        const json = (await r.json()) as ApiShape
        if (!cancelled) setData(json)
      })
      .catch((e) => {
        if (!cancelled) setError(String(e?.message || e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [filters.as_of_date])

  const displayed = useMemo(() => {
    if (!data) return []
    return filterPortfolioRows(
      data.rows.filter((row) => mine.shows(row.mbaNumber)),
      {
        client_ids: filters.client_ids,
        media_types: filters.media_types,
        statuses: filters.statuses,
        search: filters.search,
      },
      clientIdToName,
    )
  }, [data, mine, filters.client_ids, filters.media_types, filters.statuses, filters.search, clientIdToName])

  const counts = useMemo(() => countPortfolioRows(displayed), [displayed])
  const deferredFilters = useDeferredValue(filters)
  const isFilterPending = filters !== deferredFilters

  if (loading || !mine.ready) {
    return (
      <div className="space-y-4 p-4">
        <LoadingState rows={6} />
      </div>
    )
  }
  if (building) {
    return (
      <div className="p-4">
        <EmptyState
          title="Preparing today's portfolio, check back in a minute"
        />
      </div>
    )
  }
  if (error) {
    return (
      <div className="p-4">
        <ErrorState title="Couldn't load portfolio pacing" message={error} />
      </div>
    )
  }
  if (!data) return null

  const total = data.rows.length
  const filtersOn = pacingFiltersActive(filters)
  const clientFilterPending = filters.client_ids.length > 0 && !clientMapSettled
  const clientFilterUnresolved =
    clientMapSettled && isPacingClientFilterUnresolved(filters.client_ids, clientIdToName)

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-muted-foreground">
            {adminCountToLabel(data.asOf, data.countTo)}
            {data.generated_at ? (
              <span className="ml-3">Updated {formatUpdatedAt(data.generated_at)}</span>
            ) : null}
          </div>
          {(filtersOn || mine.on) && !clientFilterPending && !clientFilterUnresolved ? (
            <PacingFilterCount shown={displayed.length} total={total} />
          ) : null}
        </div>
        {isFilterPending ? (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            Updating…
          </span>
        ) : null}
      </div>
      {data.stale ? (
        <p className="text-sm text-muted-foreground">
          Showing {formatPortfolioDay(data.stale.asOf)}. Today&apos;s pacing hasn&apos;t built yet.
        </p>
      ) : null}
      {clientFilterPending ? (
        <LoadingState rows={4} />
      ) : clientFilterUnresolved ? (
        <PacingClientFilterUnavailable />
      ) : total === 0 ? (
        <EmptyState
          title="No live campaigns"
          message="No live campaigns are in scope for this date."
        />
      ) : mine.on && displayed.length === 0 ? (
        <EmptyState
          title={filtersOn ? "None of your campaigns matches these filters" : "None of your campaigns is live"}
          message="Mine shows the campaigns for your clients: the ones you follow or own, and those clients' other campaigns. Choose All in the top bar to see every campaign."
        />
      ) : filtersOn && displayed.length === 0 ? (
        <PacingFilterEmptyState />
      ) : (
        <PortfolioCardsBoard rows={displayed} asOf={data.asOf} counts={counts} layout={layout} />
      )}
    </div>
  )
}
