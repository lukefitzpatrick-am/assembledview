"use client"

import type { ReactNode } from "react"
import { useSidebar } from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"

/** Sticky save bar for the scope create and edit pages. Follows the sidebar (open, icon-only or mobile), like PlanWizardShell. */
export function ScopeFooterBar({ children }: { children: ReactNode }) {
  const { open, isMobile } = useSidebar()
  return (
    <div
      className={cn(
        "fixed bottom-0 right-0 z-50 border-t border-border bg-card p-4 transition-[left] duration-200 ease-linear",
        isMobile ? "left-0" : open ? "left-[var(--sidebar-width)]" : "left-[var(--sidebar-width-icon)]",
      )}
    >
      <div className="max-w-7xl mx-auto flex justify-end space-x-4">{children}</div>
    </div>
  )
}
