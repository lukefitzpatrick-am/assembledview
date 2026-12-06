"use client"

import { Button } from "@/components/ui/button"
import type { CapturedLineItemsLoad } from "@/lib/ava/autopopulate/types"

import type { ChatActionState } from "./ChatActionCard"

/** C-504: lines Ava prepared go into the form only on the person's Load press. Nothing is saved. */
export function LineLoadCard({
  load,
  state,
  onLoad,
  onDismiss,
}: {
  load: CapturedLineItemsLoad
  state: ChatActionState
  onLoad: () => void
  onDismiss: () => void
}) {
  const channel = load.channel === "ooh" ? "OOH" : "radio"
  const n = load.items.length
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-card px-3 py-3 shadow-e1">
      <p className="text-xs text-muted-foreground">Lines for the form (not loaded yet)</p>
      <p className="text-sm font-medium text-foreground">
        {n} {channel} line{n === 1 ? "" : "s"}
      </p>
      <p className="text-xs text-muted-foreground">
        {load.replace !== false ? `Replaces the ${channel} lines now on the form.` : `Adds to the ${channel} lines on the form.`} You check them and save.
      </p>
      {state === "done" ? (
        <p className="text-xs text-foreground">Loaded. Check the lines, then save.</p>
      ) : state === "dismissed" ? (
        <p className="text-xs text-muted-foreground">Not loaded.</p>
      ) : (
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={state === "working"} onClick={onDismiss}>
            Not now
          </Button>
          <Button type="button" size="sm" disabled={state === "working"} onClick={onLoad}>
            Load into form
          </Button>
        </div>
      )}
    </div>
  )
}
