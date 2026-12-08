"use client"

import { useCallback, useEffect, useState } from "react"
import type { LineActionMark } from "@/lib/pacing/lines/lineActions"
import type { LineIssueKind } from "@/lib/pacing/lines/lineIssues"

const OFFLINE = "Could not reach the server. Check your connection and try again."

/**
 * Mark as actioned marks for the view day (Q158). Staff only; `ready` is
 * false until migration 0140 runs, and the button stays hidden.
 */
export function useLineActions(enabled: boolean, viewDay: string) {
  const [ready, setReady] = useState(false)
  const [marks, setMarks] = useState<LineActionMark[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled || !viewDay) return
    let cancelled = false
    fetch(`/api/pacing/line-actions?${new URLSearchParams({ asOfDate: viewDay })}`, { credentials: "include" })
      .then(async (r) => (r.ok ? ((await r.json()) as { ready: boolean; marks: LineActionMark[] }) : { ready: false, marks: [] }))
      .then((json) => {
        if (cancelled) return
        setReady(json.ready)
        setMarks(json.marks)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [enabled, viewDay])

  const mark = useCallback(async (line: { mba: string; lineItemId: string }, issueKind: LineIssueKind) => {
    setError(null)
    try {
      const r = await fetch("/api/pacing/line-actions", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mbaNumber: line.mba, lineItemId: line.lineItemId, issueKind }),
      })
      const json = (await r.json().catch(() => null)) as { mark?: LineActionMark; error?: string } | null
      if (!r.ok || !json?.mark) {
        setError(json?.error ?? `Could not mark it (HTTP ${r.status})`)
        return
      }
      setMarks((current) => [json.mark!, ...current])
    } catch {
      setError(OFFLINE)
    }
  }, [])

  const undo = useCallback(async (id: number) => {
    setError(null)
    try {
      const r = await fetch(`/api/pacing/line-actions/${id}/undo`, { method: "POST", credentials: "include" })
      // 404: already undone by someone else; drop it here too.
      if (!r.ok && r.status !== 404) {
        const json = (await r.json().catch(() => null)) as { error?: string } | null
        setError(json?.error ?? `Could not undo it (HTTP ${r.status})`)
        return
      }
      setMarks((current) => current.filter((m) => m.id !== id))
    } catch {
      setError(OFFLINE)
    }
  }, [])

  return { ready: enabled && ready, marks, mark, undo, error }
}
