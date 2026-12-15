"use client"

import * as React from "react"
import { usePathname, useRouter } from "next/navigation"
import { Globe, HelpCircle, ListPlus, Search, Sparkles } from "lucide-react"

import { useAuthContext } from "@/contexts/AuthContext"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { clientFeatureOn } from "@/lib/features/client"
import {
  getAdminSidebarFooterNav,
  getAdminSidebarNav,
  getClientPaletteNav,
  getPaletteNav,
  type NavLink,
} from "@/lib/nav/routeManifest"
import { ROUTE_ICON_MAP } from "@/lib/nav/routeIcons"
import type { AdminWebReportListRow } from "@/lib/webReport/admin/list"
import { webSearchPaletteEntries } from "@/lib/webReport/admin/search"
import { openAvaChat } from "@/lib/assistantBridge"
import { buildTasksComposeHref, mbaFromPath } from "@/lib/codex/composeLink"
import { codexGet } from "@/lib/codex/readFetch"

type PageTaskContext = { mbaNumber: string; clientId: number; campaignName: string | null }

/**
 * Codex capture (roadmap phase 1): on a page about one MBA, the MBA, its
 * client and campaign for the "New task" prefill; null elsewhere or when the
 * lookup fails (the plain "New task" still works).
 */
async function loadPageTaskContext(mba: string): Promise<PageTaskContext | null> {
  try {
    const res = await codexGet(`mba-client?mba=${encodeURIComponent(mba)}`, { cache: "no-store" })
    if (!res.ok) return null
    const body = (await res.json()) as { mba_number?: string | null; client_id?: number | null; campaign_name?: string | null }
    if (!body.mba_number || typeof body.client_id !== "number") return null
    return { mbaNumber: body.mba_number, clientId: body.client_id, campaignName: body.campaign_name ?? null }
  } catch {
    return null
  }
}

const RECENTS_STORAGE_KEY = "avmediaplan.commandPalette.recents"
const MAX_RECENTS = 10

type RecentEntry = {
  href: string
  title: string
  at: number
}

function loadRecents(): RecentEntry[] {
  if (typeof window === "undefined") return []
  try {
    const raw = localStorage.getItem(RECENTS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (r): r is RecentEntry =>
          r !== null &&
          typeof r === "object" &&
          typeof (r as RecentEntry).href === "string" &&
          typeof (r as RecentEntry).title === "string" &&
          typeof (r as RecentEntry).at === "number"
      )
      .sort((a, b) => b.at - a.at)
  } catch {
    return []
  }
}

function saveRecents(entries: RecentEntry[]) {
  try {
    localStorage.setItem(RECENTS_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_RECENTS)))
  } catch {
    // ignore quota / private mode
  }
}

function recordRecent(href: string, title: string) {
  const prev = loadRecents().filter((r) => r.href !== href)
  const next: RecentEntry[] = [{ href, title, at: Date.now() }, ...prev].slice(0, MAX_RECENTS)
  saveRecents(next)
}

function isHrefVisibleForUser(
  href: string,
  isAdmin: boolean,
  userClient: string | null
): boolean {
  if (isAdmin) return true
  if (href === "/knowledge" || href.startsWith("/knowledge/")) return true
  if (href === "/account" || href === "/profile" || href === "/support") return true
  if (userClient) {
    const base = `/dashboard/${userClient}`
    if (href === base || href.startsWith(`${base}/`)) return true
  }
  return false
}

/** Palette entries: manifest-driven; admin sidebar destinations always included first. */
function getPrimaryNavItems(isAdmin: boolean, userClient: string | null): NavLink[] {
  if (isAdmin) {
    const sidebar = [...getAdminSidebarNav(), ...getAdminSidebarFooterNav()]
    const sidebarPaths = new Set(sidebar.map((s) => s.path))
    const rest = getPaletteNav(true)
      .filter((item) => !item.path.includes("[") && !sidebarPaths.has(item.path))
      .sort((a, b) => a.label.localeCompare(b.label))
    // The Data quality pages are not found with their switch off (relabel is not behind it), so the palette leaves them out then too.
    return [...sidebar, ...rest].filter(
      (item) =>
        (!item.path.startsWith("/data-quality") || item.path.startsWith("/data-quality/relabel") || clientFeatureOn("data_quality_queue")) &&
        (item.path !== "/data-quality/queue" || clientFeatureOn("data_quality_plan_list")),
    )
  }
  return getClientPaletteNav(userClient)
}

export function CommandPaletteTrigger({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex min-w-0 items-center gap-2 rounded-pill bg-am-sand px-3.5 py-1.5 text-[13px] text-am-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-w-[220px]",
        className,
      )}
      onClick={() => {
        window.dispatchEvent(new CustomEvent("av:open-command-palette"))
      }}
      aria-label="Search campaigns, clients and publishers"
      title="Search (Ctrl K)"
    >
      <Search className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />
      <span>Search</span>
      <kbd className="pointer-events-none ml-auto hidden select-none rounded-md bg-[var(--fill-track)] px-1.5 py-px text-[11px] font-medium text-am-muted sm:inline">
        Ctrl K
      </kbd>
    </button>
  )
}

export function CommandPalette() {
  const router = useRouter()
  const pathname = usePathname()
  const { isAdmin, userClient, isLoading } = useAuthContext()
  // Capture needs the compose link (codex_contained_writes, which needs codex_v2).
  const captureOn = isAdmin && clientFeatureOn("codex_contained_writes")
  const pageMba = captureOn ? mbaFromPath(pathname) : null
  const [taskContext, setTaskContext] = React.useState<PageTaskContext | null>(null)
  const [open, setOpen] = React.useState(false)
  const [cheatOpen, setCheatOpen] = React.useState(false)
  // ava_panel: the typed text can go to Ava as a question (admins, like Ava).
  const [query, setQuery] = React.useState("")
  const askAva = isAdmin && clientFeatureOn("ava_panel") && query.trim().length > 0
  const [recents, setRecents] = React.useState<RecentEntry[]>([])
  const [webEntries, setWebEntries] = React.useState<ReturnType<typeof webSearchPaletteEntries>>([])
  const webLoadedRef = React.useRef(false)

  const primaryItems = React.useMemo(
    () => (!isLoading ? getPrimaryNavItems(isAdmin, userClient) : []),
    [isAdmin, userClient, isLoading]
  )

  const refreshRecents = React.useCallback(() => {
    const all = loadRecents()
    setRecents(
      all.filter((r) => isHrefVisibleForUser(r.href, isAdmin, userClient)).slice(0, MAX_RECENTS)
    )
  }, [isAdmin, userClient])

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener("keydown", onKey)
    window.addEventListener("av:open-command-palette", onOpen)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("av:open-command-palette", onOpen)
    }
  }, [])

  React.useEffect(() => {
    if (!open || !pageMba) {
      setTaskContext(null)
      return
    }
    let cancelled = false
    void loadPageTaskContext(pageMba).then((ctx) => {
      if (!cancelled) setTaskContext(ctx)
    })
    return () => {
      cancelled = true
    }
  }, [open, pageMba])

  React.useEffect(() => {
    if (open) {
      refreshRecents()
      setCheatOpen(false)
    }
  }, [open, refreshRecents])

  // Admin only: "Web & search: {Client}" for every client with a report. Loaded once, on first open.
  React.useEffect(() => {
    if (!open || !isAdmin || webLoadedRef.current) return
    webLoadedRef.current = true
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch("/api/admin/web-reports", { cache: "no-store" })
        if (!res.ok) {
          webLoadedRef.current = false
          return
        }
        const body = (await res.json().catch(() => null)) as { rows?: AdminWebReportListRow[] } | null
        if (!cancelled) setWebEntries(webSearchPaletteEntries(body?.rows ?? []))
      } catch {
        webLoadedRef.current = false
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, isAdmin])

  React.useEffect(() => {
    if (!isAdmin) {
      setWebEntries([])
      webLoadedRef.current = false
    }
  }, [isAdmin])

  const navigate = React.useCallback(
    (href: string, title: string) => {
      recordRecent(href, title)
      setOpen(false)
      router.push(href)
    },
    [router]
  )

  /** A compose link opens once; it is not kept in Recent. */
  const compose = React.useCallback(
    (href: string) => {
      setOpen(false)
      router.push(href)
    },
    [router]
  )

  const onOpenChange = React.useCallback((next: boolean) => {
    setOpen(next)
    if (!next) {
      setCheatOpen(false)
      setQuery("")
    }
  }, [])

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      {cheatOpen ? (
        <>
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2"
              onClick={() => setCheatOpen(false)}
            >
              Back
            </Button>
            <span className="text-sm font-medium">Keyboard shortcuts</span>
          </div>
          <ul className="space-y-3 px-4 py-5 text-sm">
            <li className="flex items-center justify-between gap-4">
              <span>Open command palette</span>
              <CommandShortcut>⌘K / Ctrl+K</CommandShortcut>
            </li>
            <li className="flex items-center justify-between gap-4">
              <span>Keyboard shortcuts (from palette)</span>
              <CommandShortcut>?</CommandShortcut>
            </li>
            <li className="flex items-center justify-between gap-4">
              <span>Navigate results</span>
              <CommandShortcut>↑ ↓</CommandShortcut>
            </li>
            <li className="flex items-center justify-between gap-4">
              <span>Open selected</span>
              <CommandShortcut>Enter</CommandShortcut>
            </li>
            <li className="flex items-center justify-between gap-4">
              <span>Close</span>
              <CommandShortcut>Esc</CommandShortcut>
            </li>
          </ul>
        </>
      ) : (
        <>
          <CommandInput
            placeholder="Search pages…"
            value={query}
            onValueChange={setQuery}
            onKeyDown={(e) => {
              if (e.key === "?" && e.currentTarget.value === "") {
                e.preventDefault()
                setCheatOpen(true)
              }
            }}
          />
          <CommandList>
            <CommandEmpty>
              {isLoading ? "Loading…" : "No results found."}
            </CommandEmpty>

            {askAva && (
              <CommandGroup heading="Ava">
                <CommandItem
                  value={`ask ava ${query}`}
                  onSelect={() => {
                    onOpenChange(false)
                    openAvaChat({ message: query })
                  }}
                >
                  <Sparkles className="text-muted-foreground" />
                  <span className="truncate">Ask Ava: {query.trim()}</span>
                </CommandItem>
              </CommandGroup>
            )}

            {captureOn && (
              <CommandGroup heading="Create">
                {taskContext && (
                  <CommandItem
                    value={`new task ${taskContext.mbaNumber} ${taskContext.campaignName ?? ""}`}
                    onSelect={() =>
                      compose(
                        buildTasksComposeHref({
                          compose: "task",
                          clientId: taskContext.clientId,
                          mbaNumber: taskContext.mbaNumber,
                        }),
                      )
                    }
                  >
                    <ListPlus className="mr-2 h-4 w-4" aria-hidden />
                    New task for {taskContext.mbaNumber}
                    {taskContext.campaignName ? ` · ${taskContext.campaignName}` : ""}
                  </CommandItem>
                )}
                <CommandItem value="new task create" onSelect={() => compose(buildTasksComposeHref({ compose: "task" }))}>
                  <ListPlus className="mr-2 h-4 w-4" aria-hidden />
                  New task
                </CommandItem>
              </CommandGroup>
            )}

            {recents.length > 0 && (
              <CommandGroup heading="Recent">
                {recents.map((r) => (
                  <CommandItem
                    key={r.href}
                    value={`${r.title} ${r.href} recent`}
                    onSelect={() => navigate(r.href, r.title)}
                  >
                    <span className="truncate">{r.title}</span>
                    <span className="ml-2 truncate text-xs text-muted-foreground">{r.href}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {primaryItems.length > 0 && (
              <>
                {recents.length > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading="Go to">
                  {primaryItems.map((item) => {
                    const Icon = item.icon ? ROUTE_ICON_MAP[item.icon] : null
                    return (
                      <CommandItem
                        key={item.path}
                        value={`${item.label} ${item.path} ${item.searchTerms ?? ""}`}
                        onSelect={() => navigate(item.path, item.label)}
                      >
                        {Icon ? <Icon className="text-muted-foreground" /> : null}
                        <span>{item.label}</span>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              </>
            )}

            {isAdmin && webEntries.length > 0 ? (
              <>
                <CommandSeparator />
                <CommandGroup heading="Web & search">
                  {webEntries.map((entry) => (
                    <CommandItem
                      key={entry.href}
                      value={`${entry.label} ${entry.searchTerms}`}
                      onSelect={() => navigate(entry.href, entry.label)}
                    >
                      <Globe className="text-muted-foreground" />
                      <span>{entry.label}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            ) : null}

            <CommandSeparator />
            <CommandGroup heading="Help">
              <CommandItem
                value="keyboard shortcuts help cheat sheet"
                onSelect={() => setCheatOpen(true)}
              >
                <HelpCircle className="text-muted-foreground" />
                <span>Keyboard shortcuts</span>
                <CommandShortcut>?</CommandShortcut>
              </CommandItem>
            </CommandGroup>
          </CommandList>
          <div className="border-t px-3 py-2 text-xs text-muted-foreground">
            <span className="mr-3">Open palette ⌘K / Ctrl+K</span>
            <span>Cheat sheet ?</span>
          </div>
        </>
      )}
    </CommandDialog>
  )
}
