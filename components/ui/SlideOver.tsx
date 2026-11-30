"use client"

import { useEffect, type CSSProperties, type ReactNode } from "react"

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { useConfirm } from "@/hooks/use-confirm"
import { cn } from "@/lib/utils"

export interface SlideOverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: ReactNode
  /** Applied to the sheet panel (e.g. max width). */
  contentClassName?: string
  /** Applied to the dim overlay so the page behind can stay readable. */
  overlayClassName?: string
  /** Hide the visible title row. `title` stays as the accessible name. */
  hideHeader?: boolean
  contentStyle?: CSSProperties
  /**
   * UX2: the panel holds unsaved edits. Closing it (Esc, the overlay, the X)
   * asks first, and closing or reloading the tab warns.
   */
  dirty?: boolean
}

export function SlideOver({
  open,
  onOpenChange,
  title,
  description,
  children,
  contentClassName,
  overlayClassName,
  hideHeader,
  contentStyle,
  dirty = false,
}: SlideOverProps) {
  const { confirm, confirmDialog } = useConfirm()
  const guard = open && dirty

  useEffect(() => {
    if (!guard) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [guard])

  const handleOpenChange = async (next: boolean) => {
    if (!next && guard) {
      const discard = await confirm({
        title: "Discard unsaved changes?",
        description: "You have edits in this panel that are not saved.",
        confirmLabel: "Discard",
        cancelLabel: "Keep editing",
        tone: "destructive",
      })
      if (!discard) return
    }
    onOpenChange(next)
  }

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => void handleOpenChange(next)}>
        <SheetContent
          side="right"
          overlayClassName={overlayClassName}
          className={cn(
            "flex h-full w-full min-h-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl",
            contentClassName
          )}
          style={contentStyle}
        >
          <SheetHeader
            className={
              hideHeader
                ? "sr-only"
                : "shrink-0 border-b border-border/70 px-6 py-5 text-left"
            }
          >
            <SheetTitle>{title}</SheetTitle>
            {description ? <SheetDescription>{description}</SheetDescription> : null}
          </SheetHeader>
          {/* Content area: no padding — children handle layout (e.g. full-width accent bars) */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
        </SheetContent>
      </Sheet>
      {confirmDialog}
    </>
  )
}
