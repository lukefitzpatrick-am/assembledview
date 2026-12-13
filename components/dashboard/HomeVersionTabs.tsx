"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"

import { AdminHome } from "@/components/dashboard/AdminHome"
import DashboardOverview from "@/components/dashboard/DashboardOverview"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { homeVersionFrom, HOME_VERSION_KEY, type HomeVersion } from "@/lib/dashboard/homeVersion"

/**
 * Rollout (Luke, 13 Dec): the new admin home and the classic one side by
 * side, one tab each, so staff move across in their own time. Opens on the
 * `?view=` in the link, else the person's last choice on this device, else
 * New. Only the open tab is mounted, so the other one fetches nothing.
 */
export function HomeVersionTabs({ fromLink }: { fromLink: HomeVersion | null }) {
  const router = useRouter()
  const [view, setView] = useState<HomeVersion | null>(fromLink)

  useEffect(() => {
    try {
      // A link's choice is remembered too: the classic home rewrites the address with its own filters and drops ?view=.
      if (fromLink) window.localStorage.setItem(HOME_VERSION_KEY, fromLink)
      setView(fromLink ?? homeVersionFrom(window.localStorage.getItem(HOME_VERSION_KEY)) ?? "new")
    } catch {
      // Private mode: no remembered choice.
      setView((v) => fromLink ?? v ?? "new")
    }
  }, [fromLink])

  const choose = (next: string) => {
    const v = homeVersionFrom(next)
    if (!v) return
    setView(v)
    try {
      window.localStorage.setItem(HOME_VERSION_KEY, v)
    } catch {
      // Private mode: the choice lasts this visit.
    }
    router.replace(`/dashboard?view=${v}`, { scroll: false })
  }

  // Wait for the remembered choice, so the wrong home never loads first.
  if (!view) return null
  return (
    <Tabs value={view} onValueChange={choose} className="w-full">
      <div className="flex flex-wrap items-center gap-3 px-4 pt-4 md:px-6">
        <TabsList aria-label="Home screen version">
          <TabsTrigger value="new">New home</TabsTrigger>
          <TabsTrigger value="classic">Classic home</TabsTrigger>
        </TabsList>
        <p className="text-[13px] text-muted-foreground">
          {view === "new" ? "The new home while we roll it out. Classic is one click away." : "The home as it was. Try New home when you're ready."}
        </p>
      </div>
      <TabsContent value="new" className="mt-0">
        <AdminHome />
      </TabsContent>
      <TabsContent value="classic" className="mt-0">
        <DashboardOverview returnTo="/dashboard" />
      </TabsContent>
    </Tabs>
  )
}
