"use client"

import { useEffect, useState } from "react"
import { CalendarClock, X } from "lucide-react"

import { ChatMarkdownProse } from "@/components/ava/ChatAssistantMarkdown"
import { Button } from "@/components/ui/button"

type Brief = { id: number; week_of: string; body: string; summary: string | null }

/**
 * Codex phase 4: the Monday client brief a bell or digest link opens
 * (`/tasks?client=<id>&brief=<id>`, switch codex_routines). Read only.
 */
export default function BriefCard({ briefId }: { briefId: number }) {
  const [brief, setBrief] = useState<Brief | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/codex/briefs/${briefId}`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as (Brief & { message?: string }) | null
        if (!res.ok || !body?.body) setError(body?.message ?? "Could not load the brief.")
        else setBrief(body)
      })
      .catch((e: unknown) => {
        if ((e as { name?: string })?.name !== "AbortError") setError("Could not load the brief.")
      })
    return () => controller.abort()
  }, [briefId])

  if (closed) return null
  return (
    <section aria-label="Monday brief" className="space-y-3 rounded-card border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
          <CalendarClock className="h-4 w-4" aria-hidden /> Monday brief{brief ? `, week of ${brief.week_of}` : ""}
        </h2>
        <Button type="button" size="icon" variant="ghost" aria-label="Close the brief" onClick={() => setClosed(true)}>
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!brief && !error ? <p className="text-sm text-muted-foreground">Loading the brief…</p> : null}
      {brief?.summary ? (
        <div className="rounded-input bg-muted/40 p-3 text-sm">
          <p className="mb-1 text-xs font-medium text-muted-foreground">AVA summary</p>
          <p className="whitespace-pre-line">{brief.summary}</p>
        </div>
      ) : null}
      {brief ? <ChatMarkdownProse markdown={brief.body} /> : null}
    </section>
  )
}
