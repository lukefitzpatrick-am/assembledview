"use client"

import { Button } from "@/components/ui/button"
import type { AvaActionProposal } from "@/lib/ava/tools/types"

export type ChatActionState = "open" | "working" | "done" | "dismissed"

/** R4: an AVA proposal the person confirms. Nothing happens until Create. */
export function ChatActionCard({
  proposal,
  state,
  onCreate,
  onDismiss,
}: {
  proposal: AvaActionProposal
  state: ChatActionState
  onCreate: () => void
  onDismiss: () => void
}) {
  const s = proposal.summary
  const facts = [s.clientName, s.mbaNumber, s.dueOn ? `due ${s.dueOn}` : null, `for ${s.assigneeEmail}`].filter(Boolean).join(" · ")
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-card px-3 py-3 shadow-e1">
      <p className="text-xs text-muted-foreground">New task (not created yet)</p>
      <p className="text-sm font-medium text-foreground">{s.title}</p>
      <p className="text-xs text-muted-foreground">{facts}</p>
      {state === "done" ? (
        <p className="text-xs text-foreground">Created.</p>
      ) : state === "dismissed" ? (
        <p className="text-xs text-muted-foreground">Not created.</p>
      ) : (
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={state === "working"} onClick={onDismiss}>
            Not now
          </Button>
          <Button type="button" size="sm" disabled={state === "working"} onClick={onCreate}>
            Create
          </Button>
        </div>
      )}
    </div>
  )
}
