"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useAuthContext } from "@/contexts/AuthContext"
import { noticeAudience, RELEASE_NOTICE, shouldShowNotice, type NoticeAudience } from "@/lib/help/releaseNotice"
import { sydneyToday } from "@/lib/help/whatsNew"

const SEEN_KEY = "av.releaseNotice.seen"

function readSeen(): string | null {
  try {
    return window.localStorage.getItem(SEEN_KEY)
  } catch {
    return null
  }
}

function writeSeen(id: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, id)
  } catch {
    // Private window or blocked storage: the notice shows again next time, which is harmless.
  }
}

/** One-time "What's new" on the first sign-in after a release. Staff and clients get their own list. */
export function ReleaseNotice() {
  const { user, isLoading, isAdmin, isClient, viewAs } = useAuthContext()
  const [audience, setAudience] = useState<NoticeAudience>(null)

  useEffect(() => {
    if (isLoading || !user) return
    const who = noticeAudience({ isAdmin, isClient, viewingAs: viewAs !== null })
    if (who && shouldShowNotice(RELEASE_NOTICE, sydneyToday(), readSeen())) setAudience(who)
  }, [isLoading, user, isAdmin, isClient, viewAs])

  if (!audience) return null
  const notice = RELEASE_NOTICE[audience]
  const close = () => {
    writeSeen(RELEASE_NOTICE.id)
    setAudience(null)
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? null : close())}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{notice.title}</DialogTitle>
          <DialogDescription>{notice.intro}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed">
          {notice.items.map((item) => (
            <li key={item.text}>
              {item.text}
              {item.href ? (
                <Link href={item.href} className="ml-2 font-medium underline underline-offset-2" onClick={close}>
                  Open<span className="sr-only">: {item.text}</span>
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" onClick={close}>
            Got it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
