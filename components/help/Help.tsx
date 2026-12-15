"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { CircleHelp } from "lucide-react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useIsAdmin } from "@/contexts/AuthContext"
import { clientFeatureOn } from "@/lib/features/client"
import { HELP_TIPS, helpTopicFor, type HelpTipId } from "@/lib/help/topics"
import { formatDateShort } from "@/lib/format/date"
import { hasUnseen, recentNotes, WHATS_NEW, type WhatsNewNote } from "@/lib/help/whatsNew"

const SEEN_KEY = "av.help.whatsNewSeen"

function readSeen(): string | null {
  try {
    return window.localStorage.getItem(SEEN_KEY)
  } catch {
    return null
  }
}

function writeSeen(date: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, date)
  } catch {
    // Private window or blocked storage: the dot just shows again next time.
  }
}

/** Today in Sydney, YYYY-MM-DD: notes are dated by the Australian release day. */
function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date())
}

/** Scrolls to a step's part of the page and moves focus there (WCAG 2.4.3). */
export function showMe(anchor: string) {
  const el = document.getElementById(anchor)
  if (!el) return
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" })
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1")
  el.focus({ preventScroll: true })
}

/** Top bar Help button and the page's help panel. Renders nothing when off or when the page has no topic. */
export function HelpPanel() {
  const topic = helpTopicFor(usePathname() ?? "")
  const [open, setOpen] = useState(false)
  const pending = useRef<string | null>(null)
  // UX2: What's new, staff only (an admin viewing as a client sees none).
  const isStaff = useIsAdmin()
  // Q605: fixes and features that went live join What's new; the next update's count links to the page.
  const [live, setLive] = useState<{ notes: WhatsNewNote[]; nextUpdate: number }>({ notes: [], nextUpdate: 0 })
  useEffect(() => {
    if (!isStaff) return
    let cancelled = false
    fetch("/api/admin/work-status?view=help", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { notes?: WhatsNewNote[]; nextUpdate?: number } | null) => {
        if (!cancelled && body) setLive({ notes: body.notes ?? [], nextUpdate: body.nextUpdate ?? 0 })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isStaff])
  const notes = isStaff ? recentNotes([...WHATS_NEW, ...live.notes], todayIso()) : []
  const [unseen, setUnseen] = useState(false)
  const newestNote = notes[0]?.date ?? null
  useEffect(() => {
    setUnseen(newestNote !== null && hasUnseen(notes, readSeen()))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- notes follow newestNote
  }, [newestNote])
  if (!clientFeatureOn("in_app_help") || !topic) return null

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next && newestNote) {
      writeSeen(newestNote)
      setUnseen(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <button
        type="button"
        onClick={() => handleOpenChange(true)}
        className="relative inline-flex items-center gap-1.5 rounded-pill bg-[var(--fill-track)] px-3 py-1.5 text-[13px] text-am-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-haspopup="dialog"
      >
        <CircleHelp className="h-4 w-4" strokeWidth={1.8} aria-hidden />
        Help
        {unseen ? (
          <>
            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
            <span className="sr-only">, new changes to read</span>
          </>
        ) : null}
      </button>
      <SheetContent
        className="w-full overflow-y-auto sm:max-w-md"
        onCloseAutoFocus={(e) => {
          if (!pending.current) return
          e.preventDefault()
          showMe(pending.current)
          pending.current = null
        }}
      >
        <SheetHeader>
          <SheetTitle>{topic.title}</SheetTitle>
          <SheetDescription>{topic.summary}</SheetDescription>
        </SheetHeader>
        {notes.length > 0 ? (
          <section className="mt-6 rounded-lg bg-muted/50 p-4" aria-labelledby="help-whats-new">
            <h3 id="help-whats-new" className="text-sm font-semibold">What&apos;s new</h3>
            <ul className="mt-2 space-y-3 text-sm leading-relaxed">
              {notes.map((note) => (
                <li key={`${note.date}-${note.text}`}>
                  {note.text}
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {formatDateShort(note.date)}
                    {note.href ? (
                      <Link
                        href={note.href}
                        className="ml-3 font-medium underline underline-offset-2"
                        onClick={() => setOpen(false)}
                      >
                        Open<span className="sr-only">: {note.text}</span>
                      </Link>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {isStaff && live.nextUpdate > 0 ? (
          <p className="mt-3 text-sm">
            Coming soon: {live.nextUpdate === 1 ? "1 fix or feature is" : `${live.nextUpdate} fixes and features are`} in the next update.{" "}
            <Link href="/admin/fixes-and-features" className="font-medium underline underline-offset-2" onClick={() => setOpen(false)}>
              See Fixes and features
            </Link>
          </p>
        ) : null}
        {topic.steps?.length ? (
          <section className="mt-6" aria-labelledby="help-steps">
            <h3 id="help-steps" className="text-sm font-semibold">Steps</h3>
            <ol className="mt-2 list-decimal space-y-3 pl-5 text-sm leading-relaxed">
              {topic.steps.map((s) => (
                <li key={s.text}>
                  {s.text}
                  {s.anchor ? (
                    <button
                      type="button"
                      className="ml-2 text-sm font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        pending.current = s.anchor ?? null
                        setOpen(false)
                      }}
                    >
                      Show me
                    </button>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}
        {topic.tips?.length ? (
          <section className="mt-6" aria-labelledby="help-tips">
            <h3 id="help-tips" className="text-sm font-semibold">Good to know</h3>
            <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed">
              {topic.tips.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {topic.links?.length ? (
          <p className="mt-6 text-sm">
            {topic.links.map((l) => (
              <Link key={l.href} href={l.href} className="mr-4 underline underline-offset-2" onClick={() => setOpen(false)}>
                {l.label}
              </Link>
            ))}
          </p>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

/**
 * A "?" toggletip beside a field or figure. Opens on click or Enter, so it
 * works on touch and with a keyboard, which a hover tooltip does not.
 */
export function HelpTip({ id, label }: { id: HelpTipId; label: string }) {
  if (!clientFeatureOn("in_app_help")) return null
  return (
    <Popover>
      <PopoverTrigger
        className="ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full align-middle text-current opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Help: ${label}`}
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="text-sm leading-relaxed" role="note">
        {HELP_TIPS[id]}
      </PopoverContent>
    </Popover>
  )
}
