"use client"

/**
 * The unread notification count beside Tasks in the sidebar (Codex phase 5).
 * Reads the bell endpoint (`?limit=1`, only the count is used) on mount and
 * every two minutes, like the bell. Renders nothing with codex_notifications
 * off, at zero, or when the call fails.
 */
import { useEffect, useState } from "react"

import { codexGet } from "@/lib/codex/readFetch"
import { clientFeatureOn } from "@/lib/features/client"

export function unreadBadgeText(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null
  return count > 99 ? "99+" : String(Math.floor(count))
}

export function TasksUnreadBadge() {
  const on = clientFeatureOn("codex_notifications")
  const [unread, setUnread] = useState(0)

  useEffect(() => {
    if (!on) return
    let cancelled = false
    const load = async () => {
      try {
        const res = await codexGet("notifications?limit=1", { cache: "no-store" })
        if (!res.ok) return
        const body = (await res.json()) as { unread?: number }
        if (!cancelled) setUnread(Number(body.unread ?? 0) || 0)
      } catch {
        // The badge is a hint; the bell shows errors.
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 120_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [on])

  const text = on ? unreadBadgeText(unread) : null
  if (!text) return null
  return (
    <span
      className="num ml-auto min-w-[18px] shrink-0 rounded-full bg-destructive px-1 text-center text-[10px] font-extrabold leading-[18px] text-destructive-foreground"
      aria-label={`${text} unread`}
    >
      {text}
    </span>
  )
}
