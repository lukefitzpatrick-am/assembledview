"use client"

import { useCallback, useEffect, useState } from "react"
import { AppSidebar } from "@/components/AppSidebar"
import { DynamicBreadcrumbs } from "@/components/DynamicBreadcrumbs"
import { Separator } from "@/components/ui/separator"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { MediaPlanProvider } from "@/contexts/MediaPlanContext"
import { Toaster } from "@/components/ui/toaster"
import { Announcer } from "@/components/ui/announcer"
import dynamic from "next/dynamic"
import { SessionExpiredBanner } from "@/components/auth/SessionExpiredBanner"
import { usePathname } from "next/navigation"
import { AuthWrapper } from "@/components/AuthWrapper"
import { AuthContextProvider, useAuthContext, type ViewAsClientInfo } from "@/contexts/AuthContext"
import { ViewAsBanner } from "@/components/view-as/ViewAsBanner"
import type { UserRole } from "@/lib/rbac"
import type React from "react"
import { getAssistantContext, toggleAvaPanel } from "@/lib/assistantBridge"
import { Button } from "@/components/ui/button"
import { CommandPalette, CommandPaletteTrigger } from "@/components/CommandPalette"
import { DocumentTitleFromManifest } from "@/components/DocumentTitleFromManifest"
import { ThemeToggle } from "@/components/ThemeToggle"
import { HelpPanel } from "@/components/help/Help"
import { ReleaseNotice } from "@/components/help/ReleaseNotice"
import { CreateMenu } from "@/components/campaignSetup/CreateMenu"
import { cn } from "@/lib/utils"
import type { ChatMode } from "@/lib/ava/modes"
import type { PageContext } from "@/lib/ava/types"

// AVA loads only when shown (admins), so client users and first paint never download the chat code.
const ChatWidget = dynamic(() => import("@/components/ChatWidget").then((m) => m.ChatWidget), { ssr: false })

export function ClientLayout({
  children,
  clientSlugs,
  webSearchSlugs = [],
  codexEnabled = false,
  serverRoles = null,
  viewAs = null,
  viewAsEnabled = false,
}: {
  children: React.ReactNode
  clientSlugs: string[]
  webSearchSlugs?: string[]
  codexEnabled?: boolean
  serverRoles?: UserRole[] | null
  viewAs?: ViewAsClientInfo | null
  viewAsEnabled?: boolean
}) {
  const pathname = usePathname()
  const isHomePage = pathname === "/" || pathname === "/privacy" || pathname === "/data-deletion" || (pathname ?? "").startsWith("/screen/")
  const isAuthPage = pathname?.startsWith("/auth")
  const isShellVisible = !isHomePage && !isAuthPage
  const p = pathname ?? ""
  /** Match mediaplans create + edit UIs that use max-w-[1920px] + responsive page padding */
  const alignShellWithPlanContent =
    p === "/mediaplans/create" ||
    /^\/mediaplans\/mba\/[^/]+\/edit$/.test(p) ||
    /^\/mediaplans\/[^/]+\/edit$/.test(p)

  return (
    <AuthWrapper>
      <AuthContextProvider
        clientSlugs={clientSlugs}
        serverRoles={serverRoles}
        viewAs={viewAs}
        viewAsEnabled={viewAsEnabled}
      >
        <SidebarProvider>
          <MediaPlanProvider>
            <DocumentTitleFromManifest />
            <a
              href="#main"
              className="fixed left-4 top-0 z-[100] -translate-y-full rounded-md bg-background px-4 py-2 text-sm font-medium text-foreground shadow-md transition-transform focus-visible:translate-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Skip to content
            </a>
            {viewAs ? <ViewAsBanner viewAs={viewAs} /> : null}
            <div
              className={cn(
                "flex w-full bg-[hsl(var(--sidebar-bg))]",
                alignShellWithPlanContent ? "h-dvh overflow-hidden" : "min-h-dvh overflow-visible",
              )}
            >
              {isShellVisible && <AppSidebar webSearchSlugs={webSearchSlugs} codexEnabled={codexEnabled} />}
              <SidebarInset
                className={cn(
                  "flex-1 min-w-0 flex flex-col bg-surface-muted",
                  // Plan create/edit: hard-frame the inset so only <main> scrolls and the 48px top-bar stays put.
                  // Use dvh consistently with the outer h-dvh lock (no svh in this chain).
                  alignShellWithPlanContent
                    ? cn(
                        // Override SidebarInset's min-h-svh / peer inset min-h-[100svh-…] so the hard frame wins.
                        "min-h-0 max-h-full h-full overflow-hidden peer-data-[variant=inset]:min-h-0",
                        isShellVisible &&
                          "md:m-2 md:h-[calc(100dvh-theme(spacing.4))] md:max-h-[calc(100dvh-theme(spacing.4))] md:rounded-frame md:shadow-frame",
                      )
                    : cn(
                        "overflow-visible",
                        isShellVisible &&
                          "md:m-2 md:min-h-[calc(100svh-theme(spacing.4))] md:rounded-frame md:shadow-frame",
                      ),
                )}
              >
                {isShellVisible && (
                  <header className="flex h-[48px] shrink-0 items-center rounded-t-frame border-b border-border bg-background transition-[width,height] ease-linear dark:bg-am-panel">
                    <div
                      className={cn(
                        "flex h-full w-full items-center gap-2",
                        alignShellWithPlanContent
                          ? "mx-auto max-w-[1920px] px-4 sm:px-5 md:px-6 xl:px-8 2xl:px-10"
                          : "px-4",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <SidebarTrigger className="-ml-1 shrink-0 focus-visible:ring-offset-background" />
                        <Separator
                          orientation="vertical"
                          decorative
                          aria-hidden
                          className="mr-2 h-4 shrink-0"
                        />
                        <DynamicBreadcrumbs />
                      </div>
                      <div className="ml-auto flex shrink-0 items-center gap-2">
                        <CreateMenu />
                        <CommandPaletteTrigger />
                        <AskAvaHeaderButton />
                        <HelpPanel />
                        <ThemeToggle />
                      </div>
                    </div>
                  </header>
                )}
                {isShellVisible && (
                  <SessionExpiredBanner pathname={p} />
                )}
                <main
                  id="main"
                  tabIndex={-1}
                  className={cn(
                    "flex-1 min-w-0 overflow-y-auto bg-surface-muted outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    alignShellWithPlanContent && "min-h-0",
                    isShellVisible && "rounded-b-frame",
                  )}
                >
                  {children}
                </main>
              </SidebarInset>
            </div>
            <Toaster />
            <Announcer />
            {isShellVisible && <ReleaseNotice />}
            {isShellVisible && <CommandPalette />}
            <AssistantMount isShellVisible={isShellVisible} />
          </MediaPlanProvider>
        </SidebarProvider>
      </AuthContextProvider>
    </AuthWrapper>
  )
}

function resolveAvaChatMode(pathname: string | null): ChatMode {
  if (pathname === "/mediaplans/create") return "mediaplan_create"
  if (pathname && /^\/mediaplans\/mba\/[^/]+\/edit$/.test(pathname)) return "mediaplan_edit"
  return "general"
}

function pageContextMatchesPath(pageContext: PageContext | undefined, pathname: string | null): boolean {
  if (!pageContext || !pathname) return Boolean(pageContext)
  const route = pageContext.route
  const routePath =
    typeof route === "string" ? route : typeof route?.pathname === "string" ? route.pathname : undefined
  if (!routePath) return true
  return routePath === pathname
}

/** Opens or closes the docked Ava panel. Admins only, like Ava. */
function AskAvaHeaderButton() {
  const { isAdmin } = useAuthContext()
  if (!isAdmin) return null
  return (
    <Button type="button" variant="outline" size="sm" onClick={toggleAvaPanel}>
      Ask Ava
    </Button>
  )
}

/** AdminAssistantGate — mounts Ask Ava for admins; ignores stale bridge contexts. */
function AssistantMount({ isShellVisible }: { isShellVisible: boolean }) {
  const pathname = usePathname()
  const { user, isLoading, isAdmin } = useAuthContext()
  const [isAdminFallback, setIsAdminFallback] = useState<boolean | null>(null)

  useEffect(() => {
    if (!isShellVisible) return
    if (isLoading) return
    if (!user) {
      setIsAdminFallback(false)
      return
    }
    if (isAdmin) {
      setIsAdminFallback(true)
      return
    }

    // Fallback: if roles are missing client-side, ask the server.
    // (If the user truly isn't an admin, this will still return false.)
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch("/api/me", { method: "GET", cache: "no-store" })
        if (!res.ok) {
          if (!cancelled) setIsAdminFallback(false)
          return
        }
        const data = await res.json()
        if (!cancelled) setIsAdminFallback(Boolean(data?.isAdmin))
      } catch {
        if (!cancelled) setIsAdminFallback(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isAdmin, isLoading, isShellVisible, user])

  const showAssistant = isShellVisible && (isAdmin || isAdminFallback === true)
  const mode = resolveAvaChatMode(pathname)
  const getPageContext = useCallback(() => {
    const pageContext = getAssistantContext()?.pageContext
    if (!pageContextMatchesPath(pageContext, pathname)) return undefined
    return pageContext
  }, [pathname])

  if (!showAssistant) return null
  return <ChatWidget getPageContext={getPageContext} mode={mode} routePath={pathname ?? undefined} />
}

