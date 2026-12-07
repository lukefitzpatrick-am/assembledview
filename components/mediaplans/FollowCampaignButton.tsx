"use client"

import { Star } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/use-toast"
import { isUnauthorizedStatus, noteWriteUnauthorized, SESSION_EXPIRED_TITLE } from "@/lib/auth/writeSessionExpiry"
import { displayNameFromEmail } from "@/lib/email/address"
import { cn } from "@/lib/utils"

function followUrl(mba: string): string {
  return `/api/mediaplans/mba/${encodeURIComponent(mba)}/follow`
}

/** Follow (on) or unfollow a campaign. True when saved; a toast says why not. */
export async function saveCampaignFollow(mba: string, on: boolean): Promise<boolean> {
  try {
    const res = await fetch(followUrl(mba), { method: on ? "PUT" : "DELETE" })
    if (res.ok) return true
    if (isUnauthorizedStatus(res.status)) noteWriteUnauthorized()
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    toast({
      variant: "destructive",
      title: isUnauthorizedStatus(res.status) ? SESSION_EXPIRED_TITLE : on ? "Not followed" : "Not unfollowed",
      description: body.error || "Could not save. Try again.",
    })
  } catch {
    toast({ variant: "destructive", title: on ? "Not followed" : "Not unfollowed", description: "Could not save. Try again." })
  }
  return false
}

type Props = {
  mbaNumber: string
  /** Controlled state (the Campaigns list). Leave out and the button loads its own. */
  following?: boolean
  onChange?: (following: boolean) => void
  /** Star only, for table rows. The label still reaches screen readers. */
  iconOnly?: boolean
}

/** "Also following: Mia Wong and Sam Kerr" (Q139), or null when no one else follows. */
export function otherFollowersLine(followers: readonly string[], me: string | null): string | null {
  const names = followers.filter((f) => f !== me).map((f) => displayNameFromEmail(f) || f)
  if (names.length === 0) return null
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
  return `Also following: ${list}`
}

/**
 * Follow a campaign (staff only; 0138). A toggle: the name stays "Follow"
 * and aria-pressed carries the state (the filled star shows it on screen).
 * Shows nothing until the state is known, and nothing before 0138 runs.
 * Uncontrolled (the plan page), it also names the other staff who follow.
 */
export function FollowCampaignButton({ mbaNumber, following, onChange, iconOnly = false }: Props) {
  const [own, setOwn] = useState<boolean | null>(null)
  const [others, setOthers] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const controlled = following !== undefined
  const on = controlled ? following : own

  useEffect(() => {
    if (controlled || !mbaNumber) return
    let live = true
    fetch(followUrl(mbaNumber))
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { following?: boolean; followers?: string[]; me?: string } | null) => {
        if (!live || !body) return
        setOwn(body.following === true)
        setOthers(otherFollowersLine(body.followers ?? [], body.me ?? null))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [controlled, mbaNumber])

  if (on === null) return null

  const button = (
    <Button
      type="button"
      variant="ghost"
      size={iconOnly ? "icon" : "sm"}
      aria-pressed={on}
      aria-label={iconOnly ? `Follow ${mbaNumber}` : undefined}
      disabled={pending}
      onClick={async (event) => {
        event.stopPropagation()
        setPending(true)
        const next = !on
        if (await saveCampaignFollow(mbaNumber, next)) {
          if (!controlled) setOwn(next)
          onChange?.(next)
        }
        setPending(false)
      }}
    >
      <Star className={cn("h-4 w-4", on && "fill-current text-tone-attention")} aria-hidden />
      {iconOnly ? null : "Follow"}
    </Button>
  )
  if (!others) return button
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {button}
      <span className="text-sm text-muted-foreground">{others}</span>
    </span>
  )
}
