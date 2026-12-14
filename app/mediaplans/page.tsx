"use client"

import { useState, useEffect, useMemo, useCallback, Suspense } from "react"
import Link from "next/link"
import { useRouter, useSearchParams, usePathname } from "next/navigation"
import { Button } from "@/components/ui/button"
import { ViewStateBoundary } from "@/components/ui/ViewStateBoundary"
import { resolveListViewState } from "@/lib/ui/viewState"
import { format } from "date-fns"
import { ChevronDown, PlusCircle, Search } from "lucide-react"
import { MediaChannelTag } from "@/components/dashboard/MediaChannelTag"
import { campaignMediaTypeTagLabels } from "@/lib/dashboard/campaignMediaTypeTags"
import { PanelRow, PanelRowCell } from "@/components/layout/PanelRow"
import { PageHeader } from "@/components/layout/PageHeader"
import { useCampaignsLayout } from "@/lib/hooks/useCampaignsLayout"
import { ListGridToggle } from "@/components/ui/list-grid-toggle"
import { DashboardCampaignPlanCard, dashboardCampaignGridClassName } from "@/components/dashboard/DashboardEntityCards"
import { CampaignStatusBadge } from "@/components/campaign/CampaignStatusBadge"
import { DataTable, type DataTableColumn } from "@/components/ui/data-table"
import { FollowCampaignButton } from "@/components/mediaplans/FollowCampaignButton"
import { CampaignListActions, slugifyClientName } from "@/components/mediaplans/CampaignListActions"
import { formatAUD } from "@/lib/format/money"
import { safeFormatDate } from "@/lib/dashboard/safeFormatDate"
import {
  isScheduleEnded,
  normalizeStoredCampaignStatus,
} from "@/lib/mediaplans/campaignListStatus"
import {
  CAMPAIGN_LIST_CHIP_LABEL,
  CAMPAIGN_LIST_CHIPS,
  campaignListCsvRows,
  campaignStatusCounts,
  filterCampaignsByStatusChip,
  formatCampaignDateRange,
  mediaPillWindow,
  type CampaignListChip,
} from "@/lib/mediaplans/campaignListView"
import { matchesMediaPlanSearch } from "@/lib/mediaplans/matchesMediaPlanSearch"
import { downloadCsvRows } from "@/lib/utils/csv-export"
import { Input } from "@/components/ui/input"
import { MultiSelectCombobox } from "@/components/ui/multi-select-combobox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { InfoTip } from "@/components/finance/sections/InfoTip"
import { MyCampaignsToggle } from "@/components/pacing/lines/MyCampaignsToggle"
import { useMyCampaigns } from "@/components/pacing/lines/useMyCampaigns"
import { cn } from "@/lib/utils"
import {
  auFyFilterOptions,
  auFyShortLabel,
  campaignOverlapsAuFinancialYear,
  parseAuFySearchParam,
  serializeAuFySearchParam,
  type AuFyFilterValue,
} from "@/lib/dates/auFinancialYear"
import { useAuthContext } from "@/contexts/AuthContext"
import { clientFeatureOn } from "@/lib/features/client"
import {
  campaignLinksByMba,
  createCampaignHref,
  shellListRows,
  shellPageHref,
  TEAMS_STATE_LABEL,
  teamsStateOf,
  type ListLink,
  type ShellApiRow,
} from "@/lib/campaignSetup/listRows"
import { CampaignM365Links } from "@/components/m365/CampaignM365Links"
import { Badge } from "@/components/ui/badge"
import { normalizeClientFilterValue } from "@/lib/dashboard/homeDashboardFilters"
import {
  findPinnedClientsView,
  legacyPinnedClientsKeyForUser,
  parseSavedViewsFromStorageJson,
  readClientsFromLegacyPinKey,
  savedViewsListKeyForUser,
  serializeSavedViewsToStorageJson,
  upsertPinnedClientsView,
  type SavedDashboardViewRecord,
} from "@/lib/dashboard/savedDashboardViews"
import type { MultiSelectOption } from "@/components/ui/multi-select-combobox"

// Define the MediaPlan interface to handle both MediaPlanMaster and MediaPlanVersions
interface MediaPlan {
  id: number;
  // Use standardized field name
  mp_client_name: string;
  mba_number: string;
  mp_campaignname?: string;
  campaign_name?: string;
  version_number: number;
  campaign_status: string;
  campaign_start_date: string;
  campaign_end_date: string;
  mp_campaignbudget: number;
  /** From master overlay on GET /api/mediaplans; omit when the payload lacks it. */
  published_version_id?: number | null;
  created_at: number;
  // Media type flags (these will come from the latest version)
  mp_television?: boolean;
  mp_radio?: boolean;
  mp_newspaper?: boolean;
  mp_magazines?: boolean;
  mp_ooh?: boolean;
  mp_cinema?: boolean;
  mp_digidisplay?: boolean;
  mp_digiaudio?: boolean;
  mp_digivideo?: boolean;
  mp_bvod?: boolean;
  mp_integration?: boolean;
  mp_search?: boolean;
  mp_socialmedia?: boolean;
  mp_progdisplay?: boolean;
  mp_progvideo?: boolean;
  mp_progbvod?: boolean;
  mp_progaudio?: boolean;
  mp_progooh?: boolean;
  mp_influencers?: boolean;
  // Additional fields that might be present
  brand?: string;
  client_contact?: string;
  po_number?: string;
  fixed_fee?: boolean;
  /** Date-derived hint only — never replaces campaign_status. */
  scheduleEnded?: boolean;
  /** Phase A: made by Create campaign, no plan version yet. */
  is_shell?: boolean;
}

function campaignEditHref(plan: MediaPlan): string {
  if (plan.is_shell) return shellPageHref(plan.mba_number)
  return `/mediaplans/mba/${encodeURIComponent(plan.mba_number)}/edit?version=${plan.version_number}`
}

function CampaignMediaPills({ plan }: { plan: MediaPlan }) {
  const { shown, extra } = mediaPillWindow(campaignMediaTypeTagLabels(plan))
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shown.map((label, index) => (
        <MediaChannelTag key={`${label}-${index}`} label={label} />
      ))}
      {extra > 0 ? <span className="text-xs text-muted-foreground">+{extra}</span> : null}
    </div>
  )
}

/** Header option 2 (Q191): the status counters are the status filter, as on Pacing Today. */
const COUNTER_CHIPS = CAMPAIGN_LIST_CHIPS.filter((chip) => chip !== "cancelled")

function StatusCounter({
  label,
  count,
  budget,
  pressed,
  onClick,
}: {
  label: string
  count: number
  budget: number
  pressed: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-card border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed ? "border-foreground ring-1 ring-foreground" : "border-border",
      )}
    >
      <span className="block text-xs font-medium">{label}</span>
      <span className="block text-2xl font-semibold tabular-nums">{count}</span>
      <span className="block text-xs tabular-nums text-muted-foreground">{formatAUD(budget)} budget</span>
    </button>
  )
}

function MediaPlansPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const { user, isLoading: authLoading, isAdmin, isClient } = useAuthContext()
  const [mediaPlans, setMediaPlans] = useState<MediaPlan[]>([])
  const [filteredPlans, setFilteredPlans] = useState<MediaPlan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [listMayBeStale, setListMayBeStale] = useState(false)
  const [listFetchedAt, setListFetchedAt] = useState<number | null>(null)
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get("q") ?? "")
  const [selectedClients, setSelectedClients] = useState<string[]>([])
  const [fyFilter, setFyFilter] = useState<AuFyFilterValue>(() =>
    parseAuFySearchParam(searchParams.get("fy")),
  )
  const [statusChip, setStatusChip] = useState<CampaignListChip>("all")
  // Phase B: campaign links from one read of every link (m365_campaign_create on). null = not shown.
  const [teamsLinks, setTeamsLinks] = useState<Map<string, ListLink> | null>(null)
  const [notInTeamsOnly, setNotInTeamsOnly] = useState(false)
  const loadTeamsLinks = useCallback(async () => {
    if (!clientFeatureOn("m365_campaign_create")) return
    const res = await fetch("/api/admin/m365-links").catch(() => null)
    const body = res?.ok ? ((await res.json().catch(() => null)) as { links?: ListLink[] } | null) : null
    setTeamsLinks(body?.links ? campaignLinksByMba(body.links) : null)
  }, [])
  useEffect(() => {
    void loadTeamsLinks()
  }, [loadTeamsLinks])
  // Campaigns this person follows (0138). null hides the star column (before 0138, or the read failed).
  const [followed, setFollowed] = useState<ReadonlySet<string> | null>(null)
  const [urlHydrated, setUrlHydrated] = useState(false)
  const [pinsHydrated, setPinsHydrated] = useState(false)
  const [savedViews, setSavedViews] = useState<SavedDashboardViewRecord[]>([])
  const [savedViewJustSaved, setSavedViewJustSaved] = useState(false)

  const dashboardStorageUserId = useMemo(() => {
    if (!user) return null
    const anyUser = user as { sub?: string; email?: string; name?: string }
    const id = (anyUser?.sub || anyUser?.email || anyUser?.name || "").toString().trim()
    return id || null
  }, [user])
  const { mode: layoutMode, setMode: setLayoutMode } = useCampaignsLayout(dashboardStorageUserId)
  // Q192: Mine (followed or owned) on every visit, All one click away for the rest of the visit. Same hook as Pacing and the home.
  // Staff only, like Pacing; clients never call the my-campaigns route.
  const mineEnabled = !authLoading && isAdmin && !isClient
  const mine = useMyCampaigns(mineEnabled)
  // Hold the list until Mine has answered, so it does not show All and then jump to Mine.
  const mineSettling = mineEnabled && !mine.ready

  const savedViewsListKey = savedViewsListKeyForUser(dashboardStorageUserId)
  const legacyPinnedClientsKey = legacyPinnedClientsKeyForUser(dashboardStorageUserId)

  const clientFilterOptions: MultiSelectOption[] = useMemo(() => {
    const seen = new Set<string>()
    const options: MultiSelectOption[] = []
    for (const plan of mediaPlans) {
      const label = String(plan.mp_client_name ?? "").trim()
      if (!label) continue
      const value = normalizeClientFilterValue(label)
      if (!value || seen.has(value)) continue
      seen.add(value)
      options.push({ value, label })
    }
    return options.sort((a, b) => a.label.localeCompare(b.label))
  }, [mediaPlans])

  useEffect(() => {
    fetch("/api/mediaplans/follows")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { mbas?: string[]; ready?: boolean } | null) => {
        if (body?.ready && body.mbas) setFollowed(new Set(body.mbas))
      })
      .catch((err) => console.warn("[campaigns] followed campaigns not loaded", err))
  }, [])

  const setFollowing = useCallback((mba: string, on: boolean) => {
    setFollowed((prev) => {
      if (!prev) return prev
      const next = new Set(prev)
      if (on) next.add(mba)
      else next.delete(mba)
      return next
    })
  }, [])

  // Fetch media plans from the API
  useEffect(() => {
    const fetchMediaPlans = async () => {
      try {
        setLoading(true);
        const response = await fetch("/api/mediaplans");
        if (!response.ok) {
          throw new Error("Failed to fetch media plans");
        }
        const warning = response.headers.get("x-warning")
        const fetchedAtRaw = response.headers.get("x-cache-fetched-at")
        const fetchedAtMs = fetchedAtRaw ? Number(fetchedAtRaw) : NaN
        setListMayBeStale(warning === "served-stale-after-upstream-failure")
        setListFetchedAt(Number.isFinite(fetchedAtMs) ? fetchedAtMs : null)
        const data = await response.json();
  
        // Handle both MediaPlanMaster and MediaPlanVersions data structures
        const mediaPlansData = Array.isArray(data) ? data : [data];
        
        // Debug: Log media type flags for first plan

        // Helper function to normalize boolean values from API
        const normalizeBoolean = (value: any): boolean => {
          if (typeof value === 'boolean') return value;
          if (typeof value === 'string') {
            return value.toLowerCase() === 'true' || value === '1';
          }
          if (typeof value === 'number') return value === 1;
          return false;
        };

        // Stored status wins. Past end date is a separate scheduleEnded hint only.
        const processedPlans = mediaPlansData.map((plan) => {
          const normalizedPlan = {
            ...plan,
            mp_television: normalizeBoolean(plan.mp_television),
            mp_radio: normalizeBoolean(plan.mp_radio),
            mp_newspaper: normalizeBoolean(plan.mp_newspaper),
            mp_magazines: normalizeBoolean(plan.mp_magazines),
            mp_ooh: normalizeBoolean(plan.mp_ooh),
            mp_cinema: normalizeBoolean(plan.mp_cinema),
            mp_digidisplay: normalizeBoolean(plan.mp_digidisplay),
            mp_digiaudio: normalizeBoolean(plan.mp_digiaudio),
            mp_digivideo: normalizeBoolean(plan.mp_digivideo),
            mp_bvod: normalizeBoolean(plan.mp_bvod),
            mp_integration: normalizeBoolean(plan.mp_integration),
            mp_search: normalizeBoolean(plan.mp_search),
            mp_socialmedia: normalizeBoolean(plan.mp_socialmedia),
            mp_progdisplay: normalizeBoolean(plan.mp_progdisplay),
            mp_progvideo: normalizeBoolean(plan.mp_progvideo),
            mp_progbvod: normalizeBoolean(plan.mp_progbvod),
            mp_progaudio: normalizeBoolean(plan.mp_progaudio),
            mp_progooh: normalizeBoolean(plan.mp_progooh),
            mp_influencers: normalizeBoolean(plan.mp_influencers),
            campaign_status: normalizeStoredCampaignStatus(plan.campaign_status),
            scheduleEnded: isScheduleEnded(plan.campaign_end_date),
          }
          return normalizedPlan
        })

        // Phase A: campaigns made by Create campaign with no plan yet (status Planned, "No plan yet").
        let shellRows: MediaPlan[] = []
        if (clientFeatureOn("campaign_shell_create")) {
          const shellRes = await fetch("/api/campaigns/setup").catch(() => null)
          const shellBody = shellRes?.ok ? ((await shellRes.json().catch(() => null)) as { shells?: ShellApiRow[] } | null) : null
          const have = new Set(processedPlans.map((p) => String(p.mba_number ?? "").toLowerCase()))
          shellRows = shellListRows(shellBody?.shells ?? [], have).map((r) => ({ ...r, scheduleEnded: isScheduleEnded(r.campaign_end_date) })) as unknown as MediaPlan[]
        }

        setMediaPlans([...(processedPlans as MediaPlan[]), ...shellRows])
        setError(null)
      } catch (err) {
        console.error("Error fetching media plans:", err)
        setError(err instanceof Error ? err.message : "An unknown error occurred")
        // Keep prior rows if any; do not pretend the list is empty on failure.
      } finally {
        setLoading(false)
      }
    }

    fetchMediaPlans()
  }, [])

  // Hydrate search + FY from URL once; then keep URL in sync.
  useEffect(() => {
    if (urlHydrated) return
    setSearchTerm(searchParams.get("q") ?? "")
    setFyFilter(parseAuFySearchParam(searchParams.get("fy")))
    setUrlHydrated(true)
  }, [searchParams, urlHydrated])

  // Load Home-shared pinned clients once auth settles.
  useEffect(() => {
    if (pinsHydrated) return
    if (authLoading) return
    if (!dashboardStorageUserId || !savedViewsListKey) {
      setPinsHydrated(true)
      return
    }
    let loadedViews: SavedDashboardViewRecord[] = []
    try {
      loadedViews = parseSavedViewsFromStorageJson(
        window.localStorage.getItem(savedViewsListKey),
      )
      if (loadedViews.length === 0 && legacyPinnedClientsKey) {
        const legacyClients = readClientsFromLegacyPinKey(legacyPinnedClientsKey)
        if (legacyClients.length > 0) {
          loadedViews = upsertPinnedClientsView([], legacyClients)
          try {
            window.localStorage.setItem(
              savedViewsListKey,
              serializeSavedViewsToStorageJson(loadedViews),
            )
          } catch {
            // ignore
          }
        }
      }
    } catch {
      loadedViews = []
    }
    setSavedViews(loadedViews)
    const pinned = findPinnedClientsView(loadedViews)
    if (pinned?.filters.clients?.length) {
      setSelectedClients([...pinned.filters.clients])
    }
    setPinsHydrated(true)
  }, [
    pinsHydrated,
    authLoading,
    dashboardStorageUserId,
    savedViewsListKey,
    legacyPinnedClientsKey,
  ])

  useEffect(() => {
    if (!urlHydrated) return
    const params = new URLSearchParams(searchParams.toString())
    const q = searchTerm.trim()
    if (q) params.set("q", q)
    else params.delete("q")
    const fyParam = serializeAuFySearchParam(fyFilter)
    if (fyParam) params.set("fy", fyParam)
    else params.delete("fy")
    const next = params.toString()
    const current = searchParams.toString()
    if (next === current) return
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false })
  }, [searchTerm, fyFilter, urlHydrated, pathname, router, searchParams])

  // Search + client pins + AU FY overlap — fail-closed: never throw on missing string fields
  useEffect(() => {
    const selectedClientKeys = new Set(
      selectedClients.map((c) => normalizeClientFilterValue(c)).filter(Boolean),
    )
    const filtered = mediaPlans.filter((plan) => {
      if (
        !campaignOverlapsAuFinancialYear(
          plan.campaign_start_date,
          plan.campaign_end_date,
          fyFilter,
        )
      ) {
        return false
      }
      if (selectedClientKeys.size > 0) {
        const clientKey = normalizeClientFilterValue(plan.mp_client_name || "")
        if (!selectedClientKeys.has(clientKey)) return false
      }
      if (!searchTerm.trim()) return true
      return matchesMediaPlanSearch(plan, searchTerm)
    })
    setFilteredPlans(filtered)
  }, [searchTerm, selectedClients, fyFilter, mediaPlans])

  const scopedPlans = useMemo(
    () => filteredPlans.filter((plan) => mine.shows(String(plan.mba_number ?? ""))),
    [filteredPlans, mine],
  )

  const statusCounts = useMemo(() => campaignStatusCounts(scopedPlans), [scopedPlans])

  // Counted within the status chip, so the number matches the rows the filter shows.
  const notInTeamsCount = useMemo(
    () => (teamsLinks ? filterCampaignsByStatusChip(scopedPlans, statusChip).filter((p) => teamsStateOf(teamsLinks, p.mba_number) !== "ready").length : 0),
    [scopedPlans, statusChip, teamsLinks],
  )

  const visiblePlans = useMemo(() => {
    const byStatus = filterCampaignsByStatusChip(scopedPlans, statusChip)
    const matched = teamsLinks && notInTeamsOnly ? byStatus.filter((p) => teamsStateOf(teamsLinks, p.mba_number) !== "ready") : byStatus
    // Followed campaigns first, then newest first.
    return [...matched].sort(
      (a, b) =>
        Number(followed?.has(b.mba_number) ?? 0) - Number(followed?.has(a.mba_number) ?? 0) ||
        (b.created_at ?? 0) - (a.created_at ?? 0),
    )
  }, [scopedPlans, statusChip, followed, teamsLinks, notInTeamsOnly])

  const tableColumns = useMemo<DataTableColumn<MediaPlan>[]>(
    () => ([
      {
        id: "campaign",
        header: "Campaign",
        accessor: (plan) => plan.mp_campaignname || plan.campaign_name || "",
        cell: (plan) => (
          <span className="block min-w-[12rem]">
            <span className="block font-semibold text-foreground">
              {plan.mp_campaignname || plan.campaign_name || "—"}
            </span>
            <span className="block text-xs text-muted-foreground">{plan.mp_client_name}</span>
          </span>
        ),
      },
      {
        id: "follow",
        header: "Follow",
        accessor: (plan) => (followed?.has(plan.mba_number) ? "Following" : ""),
        sortable: false,
        csv: false,
        cell: (plan) =>
          plan.mba_number ? (
            <FollowCampaignButton
              mbaNumber={plan.mba_number}
              following={followed?.has(plan.mba_number) ?? false}
              onChange={(on) => setFollowing(plan.mba_number, on)}
              iconOnly
            />
          ) : null,
      },
      {
        id: "mba",
        header: "MBA",
        accessor: (plan) => plan.mba_number || "",
      },
      {
        id: "status",
        header: "Status",
        accessor: (plan) => plan.campaign_status || "",
        sortable: false,
        cell: (plan) => {
          const teams = teamsLinks ? teamsStateOf(teamsLinks, plan.mba_number) : "ready"
          return (
            <span className="flex flex-wrap items-center gap-1">
              <CampaignStatusBadge
                status={plan.campaign_status}
                startDate={plan.campaign_start_date}
                endDate={plan.campaign_end_date}
              />
              {teams !== "ready" ? (
                <Badge variant={teams === "failed" ? "attention" : "neutral"} size="sm">
                  {TEAMS_STATE_LABEL[teams]}
                </Badge>
              ) : null}
            </span>
          )
        },
      },
      {
        id: "dates",
        header: "Dates",
        accessor: (plan) => plan.campaign_start_date || "",
        cell: (plan) => formatCampaignDateRange(plan.campaign_start_date, plan.campaign_end_date) || "—",
      },
      {
        id: "media",
        header: "Media types",
        accessor: (plan) => campaignMediaTypeTagLabels(plan).join(", "),
        sortable: false,
        cell: (plan) => <CampaignMediaPills plan={plan} />,
      },
      {
        id: "budget",
        header: "Budget",
        align: "right",
        accessor: (plan) => plan.mp_campaignbudget || 0,
        cell: (plan) => <span className="num">{formatAUD(plan.mp_campaignbudget)}</span>,
      },
      {
        id: "version",
        header: "Version",
        align: "right",
        accessor: (plan) => plan.version_number,
        cell: (plan) => (plan.is_shell ? <span className="text-muted-foreground">No plan yet</span> : plan.version_number),
      },
      {
        id: "actions",
        header: "Actions",
        accessor: () => "",
        sortable: false,
        csv: false,
        cell: (plan) => (
          <span className="flex flex-wrap items-center gap-2">
            {plan.is_shell ? (
              <Button asChild size="sm" variant="outline">
                <Link href={shellPageHref(plan.mba_number)}>Open</Link>
              </Button>
            ) : (
              <CampaignListActions
                plan={{ ...plan, campaign_name: plan.mp_campaignname || plan.campaign_name || "" }}
              />
            )}
            {teamsLinks && plan.mba_number && teamsStateOf(teamsLinks, plan.mba_number) !== "ready" ? (
              <CampaignM365Links
                mbaNumber={plan.mba_number}
                known={teamsLinks.get(plan.mba_number.trim().toLowerCase()) ?? null}
                onChanged={() => void loadTeamsLinks()}
                folderCheck={false}
              />
            ) : null}
          </span>
        ),
      },
    ] satisfies DataTableColumn<MediaPlan>[]).filter((column) => followed !== null || column.id !== "follow"),
    [followed, setFollowing, teamsLinks, loadTeamsLinks],
  )

  const clearCampaignFilters = useCallback(() => {
    // Active filter only — do not wipe FY or saved client pins (Home clear semantics).
    setSearchTerm("")
    setSelectedClients([])
    setStatusChip("all")
    setNotInTeamsOnly(false)
  }, [])

  const writeSavedViewsToStorage = useCallback(
    (views: SavedDashboardViewRecord[]) => {
      if (!savedViewsListKey) return
      try {
        window.localStorage.setItem(savedViewsListKey, serializeSavedViewsToStorageJson(views))
      } catch {
        // ignore
      }
    },
    [savedViewsListKey],
  )

  const handleSaveSelectedClients = useCallback(() => {
    if (!savedViewsListKey) return
    const views = upsertPinnedClientsView(savedViews, selectedClients)
    setSavedViews(views)
    writeSavedViewsToStorage(views)
    if (legacyPinnedClientsKey) {
      try {
        if (selectedClients.length === 0) {
          window.localStorage.removeItem(legacyPinnedClientsKey)
        } else {
          window.localStorage.setItem(legacyPinnedClientsKey, JSON.stringify(selectedClients))
        }
      } catch {
        // ignore
      }
    }
    setSavedViewJustSaved(true)
    window.setTimeout(() => setSavedViewJustSaved(false), 1500)
  }, [
    savedViewsListKey,
    savedViews,
    selectedClients,
    writeSavedViewsToStorage,
    legacyPinnedClientsKey,
  ])

  const handleClearAllSavedViews = useCallback(() => {
    if (!savedViewsListKey) return
    try {
      window.localStorage.removeItem(savedViewsListKey)
    } catch {
      // ignore
    }
    if (legacyPinnedClientsKey) {
      try {
        window.localStorage.removeItem(legacyPinnedClientsKey)
      } catch {
        // ignore
      }
    }
    setSavedViews([])
    setSavedViewJustSaved(false)
  }, [savedViewsListKey, legacyPinnedClientsKey])

  const formatDate = useCallback(
    (value: string) => safeFormatDate(value, "dd/MM/yyyy", value || "—"),
    [],
  )

  const fyIsDefault = fyFilter === parseAuFySearchParam(null)
  const filtersActive =
    Boolean(searchTerm.trim()) ||
    selectedClients.length > 0 ||
    !fyIsDefault ||
    statusChip !== "all" ||
    notInTeamsOnly ||
    mine.on
  const clearable = Boolean(searchTerm.trim()) || selectedClients.length > 0 || statusChip !== "all" || notInTeamsOnly
  // An older year from the URL (?fy=2019) still shows in the dropdown.
  const fyOptions = useMemo(() => {
    const options = auFyFilterOptions()
    return options.some((o) => o.value === fyFilter)
      ? options
      : [...options, { value: fyFilter, label: fyFilter === "all" ? "All" : auFyShortLabel(fyFilter), title: "" }]
  }, [fyFilter])

  const exportFilteredCsv = useCallback(() => {
    downloadCsvRows(
      campaignListCsvRows(visiblePlans, {
        mediaLabels: (row) => campaignMediaTypeTagLabels(row),
        formatBudget: (amount) => formatAUD(amount ?? 0),
      }),
      "campaigns",
    )
  }, [visiblePlans])

  const campaignsViewState = useMemo(
    () =>
      resolveListViewState({
        loading: loading || authLoading || mineSettling,
        error,
        items: mediaPlans,
        visible: visiblePlans,
        filtersActive,
        clear: () => {
          clearCampaignFilters()
          if (mine.on) mine.set("all")
        },
        retry: () => {
          setError(null)
          setLoading(true)
          window.location.reload()
        },
        freshness: {
          stale: listMayBeStale,
          fetchedAt: listFetchedAt,
        },
      }),
    [
      loading,
      authLoading,
      mineSettling,
      error,
      mediaPlans,
      visiblePlans,
      filtersActive,
      clearCampaignFilters,
      mine,
      listMayBeStale,
      listFetchedAt,
    ]
  )

  return (
    <div className="flex h-full w-full flex-col gap-6 px-4 pb-10 pt-6 max-[375px]:pb-28 md:px-6">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            Campaigns
            <InfoTip label="About this list">
              Every media plan, newest first. Mine shows the campaigns you follow or own; All shows every
              campaign. Live and Completed come from campaign dates.
            </InfoTip>
          </span>
        }
        punctuate={false}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="h-9 whitespace-nowrap">
              <Link href="/admin/schedule-ingest">Load publisher schedule</Link>
            </Button>
            <Button asChild className="h-9 whitespace-nowrap">
              <Link href={createCampaignHref(clientFeatureOn("campaign_shell_create"))}>
                <PlusCircle className="mr-2 h-4 w-4" />
                Create campaign
              </Link>
            </Button>
          </div>
        }
      />

      {/* Header option 2 (Q191): one bar, client first; the counters below are the status filter. */}
      <div className="flex flex-wrap items-center gap-2">
        <MultiSelectCombobox
          options={clientFilterOptions}
          values={selectedClients}
          onValuesChange={setSelectedClients}
          placeholder="All clients"
          allSelectedText="All clients"
          selectAllText="Select all"
          clearAllText="Clear all"
          searchPlaceholder="Filter clients..."
          emptyText="No clients found."
          title="Clients"
          className="w-full sm:w-56"
          buttonClassName="h-9 font-semibold"
        />
        <div className="relative w-full sm:w-64">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search campaign or MBA"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search campaign or MBA"
            className="h-9 bg-card pl-9"
          />
        </div>
        <Select value={String(fyFilter)} onValueChange={(v) => setFyFilter(parseAuFySearchParam(v))}>
          <SelectTrigger aria-label="Financial year" className="h-9 w-28 bg-card">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {fyOptions.map((option) => (
              <SelectItem key={String(option.value)} value={String(option.value)} title={option.title}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {clearable ? (
          <Button type="button" variant="ghost" className="h-9" onClick={clearCampaignFilters}>
            Clear filters
          </Button>
        ) : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {mine.available ? (
            <MyCampaignsToggle on={mine.on} count={mine.count} onChange={mine.set} />
          ) : null}
          <ListGridToggle
            label=""
            value={layoutMode === "cards" ? "grid" : "list"}
            onChange={(next) => setLayoutMode(next === "grid" ? "cards" : "table")}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="h-9 gap-1">
                More
                <ChevronDown aria-hidden className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem disabled={visiblePlans.length === 0} onSelect={exportFilteredCsv}>
                Export CSV
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => setStatusChip(statusChip === "cancelled" ? "all" : "cancelled")}
              >
                {statusChip === "cancelled" ? "Show all statuses" : `Show cancelled (${statusCounts.cancelled.count})`}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={!savedViewsListKey}
                onSelect={(event) => {
                  // Keep the menu open so "Saved" is seen.
                  event.preventDefault()
                  handleSaveSelectedClients()
                }}
              >
                {savedViewJustSaved ? "Saved" : "Remember these clients"}
              </DropdownMenuItem>
              {savedViews.length > 0 ? (
                <DropdownMenuItem disabled={!savedViewsListKey} onSelect={handleClearAllSavedViews}>
                  Forget remembered clients
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div role="group" aria-label="Status, press to filter" className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {COUNTER_CHIPS.map((chip) => (
          <StatusCounter
            key={chip}
            label={CAMPAIGN_LIST_CHIP_LABEL[chip]}
            count={statusCounts[chip].count}
            budget={statusCounts[chip].budget}
            pressed={statusChip === chip}
            onClick={() => setStatusChip(chip === statusChip ? "all" : chip)}
          />
        ))}
      </div>
      {teamsLinks ? (
        <div>
          <Button
            size="sm"
            variant={notInTeamsOnly ? "action" : "outline"}
            aria-pressed={notInTeamsOnly}
            onClick={() => setNotInTeamsOnly((v) => !v)}
          >
            Not set up in Teams ({notInTeamsCount})
          </Button>
        </div>
      ) : null}
      {statusChip === "cancelled" ? (
        <p className="text-sm">
          Showing cancelled campaigns only.{" "}
          <button type="button" className="font-medium underline" onClick={() => setStatusChip("all")}>
            Show all
          </button>
        </p>
      ) : null}

      <PanelRow>
          <PanelRowCell
            span="full"
            className="space-y-4 bg-surface-muted py-6 -mx-4 px-4 md:-mx-6 md:px-6"
          >
          {campaignsViewState.status === "ready" &&
          campaignsViewState.freshness?.stale ? (
            <div
              role="status"
              className="rounded-card border border-tone-attention bg-tone-attention-bg px-4 py-3 text-sm text-tone-attention-fg"
            >
              Campaign list may be out of date
              {campaignsViewState.freshness.fetchedAt
                ? ` (last refreshed ${format(new Date(campaignsViewState.freshness.fetchedAt), "HH:mm")})`
                : ""}
              {" — "}a newly saved campaign may not appear yet.
            </div>
          ) : null}

          <ViewStateBoundary
            state={campaignsViewState}
            errorTitle="Couldn't load campaigns"
            emptyTitle="No campaigns yet"
            emptyMessage="Create a media plan to get started."
            emptyAction={
              <Button asChild>
                <Link href={createCampaignHref(clientFeatureOn("campaign_shell_create"))}>
                  <PlusCircle className="mr-2 h-4 w-4" />
                  Create campaign
                </Link>
              </Button>
            }
            filteredEmptyTitle="No campaigns match these filters"
            filteredEmptyMessage="Clear search, status or client filters, pick All instead of Mine, or change the financial year."
            loadingRows={6}
          >
            {() =>
              layoutMode === "cards" ? (
                <div className={dashboardCampaignGridClassName(visiblePlans.length > 12)}>
                  {visiblePlans.map((plan) => (
                    <DashboardCampaignPlanCard
                      key={plan.id}
                      plan={{
                        id: plan.id,
                        mp_clientname: plan.mp_client_name,
                        mp_campaignname: plan.mp_campaignname || plan.campaign_name || "",
                        mp_mba_number: plan.mba_number,
                        mp_version: plan.version_number,
                        mp_campaignstatus: plan.campaign_status,
                        mp_campaigndates_start: plan.campaign_start_date,
                        mp_campaigndates_end: plan.campaign_end_date,
                        mp_campaignbudget: plan.mp_campaignbudget,
                        published_version_id: plan.published_version_id,
                      }}
                      formatDate={formatDate}
                      formatCurrency={formatAUD}
                      mediaTypeTags={<CampaignMediaPills plan={plan} />}
                      showStatus
                      statusBadgeClassName=""
                      clientSlug={slugifyClientName(plan.mp_client_name)}
                      canEdit
                    />
                  ))}
                </div>
              ) : (
                <DataTable
                  columns={tableColumns}
                  rows={visiblePlans}
                  getRowId={(plan) => String(plan.id)}
                  rowHref={campaignEditHref}
                />
              )
            }
          </ViewStateBoundary>
          {!loading && !error ? (
            <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">
              {visiblePlans.length} {visiblePlans.length === 1 ? "campaign" : "campaigns"}
            </p>
          ) : null}
          </PanelRowCell>
      </PanelRow>
    </div>
  )
}

export default function MediaPlansPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full w-full flex-col gap-6 px-4 pb-10 pt-6 md:px-6">
          <p className="text-sm text-muted-foreground">Loading campaigns…</p>
        </div>
      }
    >
      <MediaPlansPageInner />
    </Suspense>
  )
}
