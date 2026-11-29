"use client"

/**
 * The plan's work in Tasks on the plan form rail (both pages; Codex roadmap
 * phase 1, P1-7): open tasks, linked tasks and live pacing for this MBA, read
 * only. Renders nothing without a saved MBA (create, before the first save),
 * for anyone Codex refuses, or with codex_work_views off. Loaded lazily.
 */
import dynamic from "next/dynamic"

import { clientFeatureOn } from "@/lib/features/client"

const CodexWorkPanel = dynamic(() => import("@/components/codex-read/CodexWorkPanel"), { ssr: false })

export function PlanCodexPanel({ mbaNumber }: { mbaNumber: string | null | undefined }) {
  const mba = (mbaNumber ?? "").trim()
  if (!mba || !clientFeatureOn("codex_work_views")) return null
  return (
    <div className="mt-4">
      <CodexWorkPanel kind="mba" refValue={mba} label="Work in Tasks" showMeetings={false} compact />
    </div>
  )
}
