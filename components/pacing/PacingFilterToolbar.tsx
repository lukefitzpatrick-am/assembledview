"use client"

import { activeClients } from "@/lib/clients/archive"
import { useCallback, useEffect, useMemo, useState } from "react"
import { format, parseISO } from "date-fns"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { MultiSelectCombobox } from "@/components/ui/multi-select-combobox"
import { SingleDatePicker } from "@/components/ui/single-date-picker"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { usePacingFilterStore, usePacingFilterStoreApi, createDefaultPacingFilters, type PacingFilterState } from "@/lib/pacing/usePacingFilterStore"
import {
  PACING_MEDIA_TYPE_OPTIONS,
  PACING_STATUS_OPTIONS,
} from "@/lib/pacing/pacingFilters"
import { buildPacingSearchParams } from "@/lib/pacing/pacingHref"
import { PortfolioLayoutToggle } from "@/components/pacing/portfolio/PortfolioLayoutToggle"

type ClientOption = { value: string; label: string }

const YMD = /^\d{4}-\d{2}-\d{2}$/

const ADMIN_TOOLS_FILTER_REASON =
  "Not available on admin tools — these lists are unfiltered"

function pacingFilterStateEqual(a: PacingFilterState, b: PacingFilterState): boolean {
  return (
    a.as_of_date === b.as_of_date &&
    a.search === b.search &&
    a.client_ids.join("\0") === b.client_ids.join("\0") &&
    a.media_types.join("\0") === b.media_types.join("\0") &&
    a.statuses.join("\0") === b.statuses.join("\0")
  )
}

function stateFromSearchParams(sp: URLSearchParams): PacingFilterState {
  const base = createDefaultPacingFilters()
  const asOf = sp.get("asOf")
  // Legacy ?from/?to are ignored (range was never applied server-side).
  return {
    client_ids: sp.has("clients")
      ? (sp.get("clients") || "").split(",").filter(Boolean)
      : [],
    media_types: sp.has("media") ? (sp.get("media") || "").split(",").filter(Boolean) : [],
    statuses: sp.has("status") ? (sp.get("status") || "").split(",").filter(Boolean) : [],
    as_of_date: asOf && YMD.test(asOf) ? asOf : base.as_of_date,
    search: sp.get("q")?.trim() ?? "",
  }
}

const WHOLE_CAMPAIGN_FILTER_REASON =
  "This page shows the whole campaign. Filters apply on Today, All lines and By channel"

function pacingToolbarScope(pathname: string): {
  rowFiltersDisabled: boolean
  asOfDisabled: boolean
  rowFilterReason: string | undefined
  asOfReason: string | undefined
} {
  const isAdminTools =
    pathname.includes("/pacing/admin/") || pathname.startsWith("/pacing/data-issues")
  if (isAdminTools) {
    return {
      rowFiltersDisabled: true,
      asOfDisabled: true,
      rowFilterReason: ADMIN_TOOLS_FILTER_REASON,
      asOfReason: ADMIN_TOOLS_FILTER_REASON,
    }
  }
  // One line or one campaign is shown whole: the row filters would hide nothing there.
  if (pathname.startsWith("/pacing/campaign/") || pathname.startsWith("/pacing/line/")) {
    return {
      rowFiltersDisabled: true,
      asOfDisabled: false,
      rowFilterReason: WHOLE_CAMPAIGN_FILTER_REASON,
      asOfReason: undefined,
    }
  }
  return {
    rowFiltersDisabled: false,
    asOfDisabled: false,
    rowFilterReason: undefined,
    asOfReason: undefined,
  }
}

/**
 * Pacing's filters, laid out inline in the shell's one bar (top option 2):
 * client first, then channel, status (off Today, where the counter cards are
 * the status filter, unless one is already set), search and the day.
 * Below lg the filters fold into one Filters sheet.
 */
export function PacingFilterToolbar({ showStatus = true }: { showStatus?: boolean }) {
  const router = useRouter()
  const pathname = usePathname() ?? ""
  const searchParamsFromRouter = useSearchParams()
  const searchParamsString = searchParamsFromRouter?.toString() ?? ""
  const searchParams = useMemo(
    () => new URLSearchParams(searchParamsString),
    [searchParamsString],
  )
  const store = usePacingFilterStoreApi()

  const filters = usePacingFilterStore((s) => s.filters)
  const setFilters = usePacingFilterStore((s) => s.setFilters)
  const setFiltersState = usePacingFilterStore((s) => s.setFiltersState)
  const resetToDefaults = usePacingFilterStore((s) => s.resetToDefaults)
  const assignedClientIds = usePacingFilterStore((s) => s.assignedClientIds)

  const [clientOptions, setClientOptions] = useState<ClientOption[]>([])
  const [mobileOpen, setMobileOpen] = useState(false)

  const isScopedTenant = assignedClientIds.length > 0
  const isPortfolio =
    pathname === "/pacing/campaigns" || pathname.startsWith("/pacing/campaigns/")
  const { rowFiltersDisabled, asOfDisabled, rowFilterReason, asOfReason } = useMemo(
    () => pacingToolbarScope(pathname),
    [pathname],
  )

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/clients")
        if (!res.ok) return
        const data = await res.json()
        let options = activeClients(Array.isArray(data) ? data : [])
          .map((c: Record<string, unknown>) => ({
            value: String(c.id),
            label: String(c.mp_client_name || c.clientname_input || c.name || `Client ${c.id}`),
          }))
          .sort((a: ClientOption, b: ClientOption) => a.label.localeCompare(b.label))
        if (isScopedTenant) {
          const allow = new Set(assignedClientIds)
          options = options.filter((o) => allow.has(o.value))
        }
        setClientOptions(options)
      } catch {
        setClientOptions([])
      }
    }
    void load()
  }, [isScopedTenant, assignedClientIds])

  const asOfValue = useMemo((): Date | null => {
    try {
      const d = parseISO(filters.as_of_date)
      return Number.isNaN(d.getTime()) ? null : d
    } catch {
      return null
    }
  }, [filters.as_of_date])

  useEffect(() => {
    const next = stateFromSearchParams(new URLSearchParams(searchParams.toString()))
    const cur = store.getState().filters
    if (pacingFilterStateEqual(cur, next)) return
    setFiltersState(next)
  }, [searchParams, searchParamsString, setFiltersState, store])

  useEffect(() => {
    // Keep the page's own params (?mba on the line page, ?line on the campaign overview).
    const params = buildPacingSearchParams(filters, new URLSearchParams(searchParamsString))
    const qs = params.toString()
    if (searchParamsString === qs) return
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }, [filters, pathname, router, searchParamsString])

  const onAsOfChange = useCallback(
    (next?: Date) => {
      if (!next || asOfDisabled) return
      setFilters({ as_of_date: format(next, "yyyy-MM-dd") })
    },
    [asOfDisabled, setFilters],
  )

  const mediaOptions = useMemo(
    () => PACING_MEDIA_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
    [],
  )

  const statusOptions = useMemo(
    () => PACING_STATUS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
    [],
  )

  const filtersAtDefaults = useMemo(
    () => pacingFilterStateEqual(filters, createDefaultPacingFilters()),
    [filters],
  )

  // The sync effect writes the URL, keeping the page's own params (?mba, ?line, ?from).
  const onReset = useCallback(() => resetToDefaults(), [resetToDefaults])

  const resetDisabledReason = filtersAtDefaults
    ? "Filters are already at defaults"
    : undefined

  const sheetControls = (
    <>
      <div>
        <MultiSelectCombobox
          options={clientOptions}
          values={filters.client_ids}
          onValuesChange={(values) => setFilters({ client_ids: values })}
          placeholder="Clients"
          allSelectedText={isScopedTenant ? "All my clients" : "All clients"}
          searchPlaceholder="Search clients…"
          buttonClassName="w-full"
          emptyMeansAll
          disabled={rowFiltersDisabled}
          title={rowFilterReason}
        />
      </div>
      <div>
        <MultiSelectCombobox
          options={mediaOptions}
          values={filters.media_types}
          onValuesChange={(values) => setFilters({ media_types: values })}
          placeholder="Channel"
          allSelectedText="All channels"
          searchPlaceholder="Search…"
          buttonClassName="w-full"
          emptyMeansAll
          disabled={rowFiltersDisabled}
          title={rowFilterReason}
        />
      </div>
      <div className={showStatus || filters.statuses.length > 0 ? undefined : "hidden"}>
        <MultiSelectCombobox
          options={statusOptions}
          values={filters.statuses}
          onValuesChange={(values) => setFilters({ statuses: values })}
          placeholder="Status"
          allSelectedText="All statuses"
          searchPlaceholder="Search…"
          buttonClassName="w-full"
          emptyMeansAll
          disabled={rowFiltersDisabled}
          title={rowFilterReason}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label className="text-xs font-medium text-muted-foreground">As of</Label>
        <SingleDatePicker
          value={asOfValue}
          onChange={onAsOfChange}
          dateFormat="dd MMM yyyy"
          placeholder={<span>As of date</span>}
          className="h-9 w-full justify-start font-normal"
          disabled={asOfDisabled}
          title={asOfReason}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="pacing-toolbar-search-mobile" className="text-xs font-medium text-muted-foreground">
          Search
        </Label>
        <Input
          id="pacing-toolbar-search-mobile"
          value={filters.search}
          onChange={(e) => setFilters({ search: e.target.value })}
          placeholder="Line items, campaigns…"
          className="focus-visible:ring-2 focus-visible:ring-ring"
          disabled={rowFiltersDisabled}
          title={rowFilterReason}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="link"
          className="h-auto px-2 text-muted-foreground"
          onClick={onReset}
          disabled={Boolean(resetDisabledReason)}
          title={resetDisabledReason ?? "Reset filters to defaults"}
        >
          Reset
        </Button>
      </div>
    </>
  )

  const statusVisible = showStatus || filters.statuses.length > 0

  return (
    <>
      <div className="flex gap-2 lg:hidden">
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm">
              Filters
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="h-[min(85vh,720px)]">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription className="sr-only">Filter pacing data.</SheetDescription>
            </SheetHeader>
            <div className="mt-4 grid grid-cols-1 gap-4">{sheetControls}</div>
          </SheetContent>
        </Sheet>
        {isPortfolio ? <PortfolioLayoutToggle /> : null}
      </div>
      <div className="hidden lg:contents">
        <div className="w-[200px] shrink-0">
          <MultiSelectCombobox
            options={clientOptions}
            values={filters.client_ids}
            onValuesChange={(values) => setFilters({ client_ids: values })}
            placeholder="Clients"
            allSelectedText={isScopedTenant ? "All my clients" : "All clients"}
            searchPlaceholder="Search clients…"
            buttonClassName="w-full border-foreground font-semibold"
            emptyMeansAll
            disabled={rowFiltersDisabled}
            title={rowFilterReason}
          />
        </div>
        <div className="w-[150px] shrink-0">
          <MultiSelectCombobox
            options={mediaOptions}
            values={filters.media_types}
            onValuesChange={(values) => setFilters({ media_types: values })}
            placeholder="Channel"
            allSelectedText="All channels"
            searchPlaceholder="Search…"
            buttonClassName="w-full"
            emptyMeansAll
            disabled={rowFiltersDisabled}
            title={rowFilterReason}
          />
        </div>
        {statusVisible ? (
          <div className="w-[150px] shrink-0">
            <MultiSelectCombobox
              options={statusOptions}
              values={filters.statuses}
              onValuesChange={(values) => setFilters({ statuses: values })}
              placeholder="Status"
              allSelectedText="All statuses"
              searchPlaceholder="Search…"
              buttonClassName="w-full"
              emptyMeansAll
              disabled={rowFiltersDisabled}
              title={rowFilterReason}
            />
          </div>
        ) : null}
        <Input
          id="pacing-toolbar-search"
          aria-label="Search lines"
          value={filters.search}
          onChange={(e) => setFilters({ search: e.target.value })}
          placeholder="Search lines"
          className="h-9 w-[170px] shrink-0 focus-visible:ring-2 focus-visible:ring-ring"
          disabled={rowFiltersDisabled}
          title={rowFilterReason}
        />
        <div className="w-[130px] shrink-0">
          <SingleDatePicker
            value={asOfValue}
            onChange={onAsOfChange}
            dateFormat="d MMM"
            placeholder={<span>As of</span>}
            className="h-9 w-full justify-start font-normal"
            aria-label="As of date"
            disabled={asOfDisabled}
            title={asOfReason ?? "As of date"}
          />
        </div>
        {filtersAtDefaults ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0 text-muted-foreground"
            onClick={onReset}
            title="Reset filters to defaults"
          >
            Reset
          </Button>
        )}
        {isPortfolio ? <PortfolioLayoutToggle /> : null}
      </div>
    </>
  )
}
