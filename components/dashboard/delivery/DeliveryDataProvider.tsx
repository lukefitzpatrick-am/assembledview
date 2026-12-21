"use client"

import type { ReactNode } from "react"
import { useEffect, useMemo, useState } from "react"
import { parseDateNativeSafe } from "@/lib/dates/parseDateNativeSafe"
import type { PacingRow as CombinedPacingRow } from "@/lib/snowflake/pacing-service"
import type { SearchPacingResponse } from "@/lib/snowflake/search-pacing-service"
import {
  indexReportedSpendByLineDate,
  type ReportedSpendDay,
} from "@/lib/delivery/programmatic/applyReportedSpend"
import type { DeliveryConversions } from "./channels/conversionTiles"
import { failureText, readApiError } from "@/lib/http/readApiError"

type DeliveryDataProviderProps = {
  mbaNumber: string
  metaLineItemIds: string[]
  tiktokLineItemIds: string[]
  redditLineItemIds: string[]
  pinterestLineItemIds: string[]
  progDisplayLineItemIds: string[]
  progVideoLineItemIds: string[]
  progOohLineItemIds: string[]
  directDigitalLineItemIds: string[]
  campaignStart?: string
  campaignEnd?: string
  fromDate?: string
  toDate?: string
  searchEnabled?: boolean
  searchLineItemIds?: string[]
  children: (props: {
    rows: CombinedPacingRow[]
    search: SearchPacingResponse | null
    loading: boolean
    error: string | null
    reportedSpendByLineDate: Map<string, Map<string, number>>
    deliveryLineIds: ReadonlySet<string>
    /** Chosen conversions when the client's switch is on; null when off or not loaded. */
    conversions: DeliveryConversions | null
  }) => ReactNode
}

function normalizeISODateOnly(value?: string | null): string | null {
  if (!value) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  const parsed = parseDateNativeSafe(trimmed)
  return parsed ? parsed.toISOString().slice(0, 10) : null
}

function cleanId(v: unknown): string | null {
  const s = String(v ?? "").trim().toLowerCase()
  if (!s || s === "undefined" || s === "null") return null
  return s
}

function uniq(ids: string[]): string[] {
  return Array.from(new Set(ids.filter(Boolean))).sort()
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    throw new Error(failureText(await readApiError(response, "Delivery data couldn't load. Try again.")))
  }

  const contentType = response.headers.get("content-type") || ""
  if (!contentType.includes("application/json")) {
    const text = await response.text()
    throw new Error(`Expected JSON but got ${contentType}. Response: ${text.slice(0, 200)}`)
  }

  return response.json() as Promise<T>
}

export default function DeliveryDataProvider({
  mbaNumber,
  metaLineItemIds,
  tiktokLineItemIds,
  redditLineItemIds,
  pinterestLineItemIds,
  progDisplayLineItemIds,
  progVideoLineItemIds,
  progOohLineItemIds,
  directDigitalLineItemIds,

  campaignStart,
  campaignEnd,
  fromDate,
  toDate,
  searchEnabled,
  searchLineItemIds,
  children,
}: DeliveryDataProviderProps) {
  const [rows, setRows] = useState<CombinedPacingRow[]>([])
  const [search, setSearch] = useState<SearchPacingResponse | null>(null)
  const [reportedSpendByLineDate, setReportedSpendByLineDate] = useState<
    Map<string, Map<string, number>>
  >(() => new Map())
  const [deliveryLineIds, setDeliveryLineIds] = useState<ReadonlySet<string>>(() => new Set())
  const [loading, setLoading] = useState(false)
  const [conversions, setConversions] = useState<DeliveryConversions | null>(null)
  const [error, setError] = useState<string | null>(null)

  const allLineItemIds = useMemo(() => {
    return uniq(
      [
        ...(metaLineItemIds ?? []),
        ...(tiktokLineItemIds ?? []),
        ...(redditLineItemIds ?? []),
        ...(pinterestLineItemIds ?? []),
        ...(progDisplayLineItemIds ?? []),
        ...(progVideoLineItemIds ?? []),
        ...(progOohLineItemIds ?? []),
        ...(directDigitalLineItemIds ?? []),
      ]
        .map((id) => cleanId(id))
        .filter(Boolean) as string[]
    )
  }, [metaLineItemIds, tiktokLineItemIds, redditLineItemIds, pinterestLineItemIds, progDisplayLineItemIds, progVideoLineItemIds, progOohLineItemIds, directDigitalLineItemIds])

  const allIdsKey = useMemo(() => {
    return [
      `meta:${metaLineItemIds.join(",")}`,
      `tiktok:${tiktokLineItemIds.join(",")}`,
      `reddit:${redditLineItemIds.join(",")}`,
      `pinterest:${pinterestLineItemIds.join(",")}`,
      `pd:${progDisplayLineItemIds.join(",")}`,
      `pv:${progVideoLineItemIds.join(",")}`,
      `po:${progOohLineItemIds.join(",")}`,
      `dd:${directDigitalLineItemIds.join(",")}`,
    ].join("|")
  }, [metaLineItemIds, tiktokLineItemIds, redditLineItemIds, pinterestLineItemIds, progDisplayLineItemIds, progVideoLineItemIds, progOohLineItemIds, directDigitalLineItemIds])

  const normalizedSearchLineItemIds = useMemo(() => {
    const ids = (searchLineItemIds ?? [])
      .map((id) => cleanId(id))
      .filter(Boolean) as string[]
    return uniq(ids)
  }, [searchLineItemIds])

  const includeSearch = useMemo(() => {
    return searchEnabled === true && normalizedSearchLineItemIds.length > 0
  }, [searchEnabled, normalizedSearchLineItemIds.length])

  const normalizedBulkStart = useMemo(
    () => normalizeISODateOnly(fromDate ?? campaignStart) ?? "",
    [fromDate, campaignStart]
  )
  const normalizedBulkEnd = useMemo(
    () => normalizeISODateOnly(toDate ?? campaignEnd) ?? "",
    [toDate, campaignEnd]
  )

  const searchKey = useMemo(() => {
    return [
      includeSearch ? "1" : "0",
      `ids:${normalizedSearchLineItemIds.join(",")}`,
      `start:${normalizedBulkStart}`,
      `end:${normalizedBulkEnd}`,
    ].join("|")
  }, [includeSearch, normalizedSearchLineItemIds, normalizedBulkStart, normalizedBulkEnd])

  useEffect(() => {
    const anyBulkIds = allLineItemIds.length > 0
    const anySearch = includeSearch

    if (!anyBulkIds && !anySearch) {
      setRows([])
      setSearch(null)
      setReportedSpendByLineDate(new Map())
      setDeliveryLineIds(new Set())
      setLoading(false)
      setError(null)
      return
    }

    const startDate = normalizedBulkStart || undefined
    const endDate = normalizedBulkEnd || undefined

    const fetchAll = async () => {
      setLoading(true)
      setError(null)

      try {
        const data = await postJson<{
          ok: boolean
          rows?: CombinedPacingRow[]
          search?: SearchPacingResponse | null
          reportedSpendDaily?: ReportedSpendDay[]
          deliveryLineIds?: string[]
          error?: string
        }>(
          "/api/pacing/bulk",
          {
            mbaNumber,
            lineItemIds: allLineItemIds,
            startDate,
            endDate,
            includeSearch,
            searchLineItemIds: normalizedSearchLineItemIds,
            searchStartDate: startDate,
            searchEndDate: endDate,
          }
        )

        const nextRows = Array.isArray((data as any)?.rows) ? ((data as any).rows as CombinedPacingRow[]) : []
        setRows(nextRows)
        setSearch(includeSearch ? ((data as any)?.search ?? null) : null)
        setReportedSpendByLineDate(
          indexReportedSpendByLineDate(
            Array.isArray(data?.reportedSpendDaily) ? data.reportedSpendDaily : [],
          ),
        )
        setDeliveryLineIds(
          new Set(
            (Array.isArray(data?.deliveryLineIds) ? data.deliveryLineIds : [])
              .map((id) => String(id).trim().toLowerCase())
              .filter(Boolean),
          ),
        )
        setError(data && (data as any).error ? String((data as any).error) : null)
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err)
        setError(errorMessage)
        setRows([])
        setSearch(null)
        setReportedSpendByLineDate(new Map())
        setDeliveryLineIds(new Set())
      } finally {
        setLoading(false)
      }
    }

    fetchAll().catch((err) => {
      const errorMessage = err instanceof Error ? err.message : String(err)
      setError(errorMessage)
      setRows([])
      setSearch(null)
      setReportedSpendByLineDate(new Map())
      setDeliveryLineIds(new Set())
      setLoading(false)
    })
  }, [
    mbaNumber,
    allIdsKey,
    searchKey,
    campaignStart,
    campaignEnd,
    fromDate,
    toDate,
    allLineItemIds,
    includeSearch,
    normalizedSearchLineItemIds,
    normalizedBulkStart,
    normalizedBulkEnd,
  ])

  // Conversions are a separate, optional read. The route answers enabled:false
  // without touching Snowflake when the client's switch is off.
  const conversionIdsKey = useMemo(
    () => uniq([...allLineItemIds, ...normalizedSearchLineItemIds]).join(","),
    [allLineItemIds, normalizedSearchLineItemIds],
  )
  useEffect(() => {
    const ids = conversionIdsKey ? conversionIdsKey.split(",") : []
    if (!mbaNumber || ids.length === 0) {
      setConversions(null)
      return
    }
    let cancelled = false
    postJson<{
      ok: boolean
      enabled?: boolean
      headline?: DeliveryConversions["headline"]
      showRevenue?: boolean
      trackedPlatforms?: string[]
      valuePlatforms?: string[]
      lines?: DeliveryConversions["lines"]
    }>("/api/pacing/conversions", {
      mbaNumber,
      lineItemIds: ids,
      startDate: normalizedBulkStart || undefined,
      endDate: normalizedBulkEnd || undefined,
    })
      .then((data) => {
        if (cancelled) return
        if (!data?.ok || !data.enabled || !data.headline) {
          setConversions(null)
          return
        }
        setConversions({
          headline: data.headline,
          showRevenue: data.showRevenue === true,
          trackedPlatforms: Array.isArray(data.trackedPlatforms) ? data.trackedPlatforms : [],
          valuePlatforms: Array.isArray(data.valuePlatforms) ? data.valuePlatforms : [],
          lines: Array.isArray(data.lines) ? data.lines : [],
        })
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.warn("[DeliveryDataProvider] conversions failed", err instanceof Error ? err.message : err)
        setConversions(null)
      })
    return () => {
      cancelled = true
    }
  }, [mbaNumber, conversionIdsKey, normalizedBulkStart, normalizedBulkEnd])

  return <>{children({ rows, search, loading, error, reportedSpendByLineDate, deliveryLineIds, conversions })}</>
}
