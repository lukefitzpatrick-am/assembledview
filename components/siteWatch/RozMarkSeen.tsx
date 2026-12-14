"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { useToast } from "@/components/ui/use-toast"

export type RozSeenGroup = { siteId: number; category: string; field: string; severity: string; key: string; upTo: string }

/** Mark seen (Q416): hides a grouped change until a new change joins it. */
export function RozMarkSeen({ group, label }: { group: RozSeenGroup; label: string }) {
  const router = useRouter()
  const { toast } = useToast()
  const [busy, setBusy] = useState(false)

  async function mark() {
    setBusy(true)
    try {
      const res = await fetch("/api/site-watch/changes/seen", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(group),
      })
      if (!res.ok) {
        toast({ title: "Not marked", description: "Try again.", variant: "destructive" })
        return
      }
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void mark()} aria-label={`Mark seen: ${label}`}>
      Mark seen
    </Button>
  )
}
