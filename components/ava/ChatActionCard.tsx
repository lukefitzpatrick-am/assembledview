"use client"

import { Button } from "@/components/ui/button"
import type { AvaActionProposal } from "@/lib/ava/tools/types"

export type ChatActionState = "open" | "working" | "done" | "dismissed"

/** R4: an AVA proposal the person confirms. Nothing happens until they press the confirm button. */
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
  const copy =
    proposal.action === "m365_mail_draft"
      ? { kicker: "Email draft (not saved yet)", confirm: "Save draft in Outlook", done: "Saved in your Outlook Drafts.", undone: "Not saved." }
      : proposal.action === "client_brain_save"
        ? { kicker: "Client brain (not saved yet). Read it all before saving.", confirm: "Save", done: "Saved to the client.", undone: "Not saved." }
        : { kicker: "New task (not created yet)", confirm: "Create", done: "Created.", undone: "Not created." }
  return (
    <div className="flex w-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-card px-3 py-3 shadow-e1">
      <p className="text-xs text-muted-foreground">{copy.kicker}</p>
      {proposal.action === "client_brain_save" ? (
        <>
          <p className="text-sm font-medium text-foreground">{proposal.summary.clientName}</p>
          {/* Plain text, never rendered as markdown: no links or images from the brain become live. */}
          <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 p-2 font-sans text-xs text-foreground">
            {proposal.summary.brain}
          </pre>
          {Object.keys(proposal.summary.links).length ? (
            <p className="break-all text-xs text-muted-foreground">
              Links: {Object.entries(proposal.summary.links)
                .map(([k, v]) => `${k} ${v}${proposal.summary.replaces?.includes(k) ? " (replaces the current one)" : ""}`)
                .join(" · ")}
            </p>
          ) : null}
        </>
      ) : proposal.action === "m365_mail_draft" ? (
        <>
          <p className="text-sm font-medium text-foreground">{proposal.summary.subject}</p>
          <p className="break-words text-xs text-muted-foreground">
            To {proposal.summary.to.join(", ")}
            {proposal.summary.cc.length ? ` · Cc ${proposal.summary.cc.join(", ")}` : ""}
          </p>
          <p className="whitespace-pre-wrap break-words text-xs text-foreground">{proposal.summary.preview}</p>
        </>
      ) : (
        <>
          <p className="text-sm font-medium text-foreground">{proposal.summary.title}</p>
          <p className="text-xs text-muted-foreground">
            {[
              proposal.summary.clientName,
              proposal.summary.mbaNumber,
              proposal.summary.dueOn ? `due ${proposal.summary.dueOn}` : null,
              `for ${proposal.summary.assigneeEmail}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </>
      )}
      {state === "done" ? (
        <p className="text-xs text-foreground">{copy.done}</p>
      ) : state === "dismissed" ? (
        <p className="text-xs text-muted-foreground">{copy.undone}</p>
      ) : (
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={state === "working"} onClick={onDismiss}>
            Not now
          </Button>
          <Button type="button" size="sm" disabled={state === "working"} onClick={onCreate}>
            {copy.confirm}
          </Button>
        </div>
      )}
    </div>
  )
}
