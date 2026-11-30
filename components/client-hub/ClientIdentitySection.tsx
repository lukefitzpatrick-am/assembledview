import Link from "next/link"

import { Panel, PanelContent, PanelDescription, PanelHeader, PanelTitle } from "@/components/layout/Panel"
import { StatusPill } from "@/components/ui/status-pill"
import type { ClientIdentityRow, IdentityState } from "@/lib/clients/identity"
import type { Tone } from "@/lib/design/status"

const STATE: Record<IdentityState, { tone: Tone; label: string }> = {
  linked: { tone: "action", label: "Linked" },
  missing: { tone: "attention", label: "Missing" },
  not_ready: { tone: "neutral", label: "Not ready" },
}

/**
 * UX1 item 8: where this client is linked in each outside system, read only.
 * Each row links to the screen that fixes it.
 */
export function ClientIdentitySection({ rows }: { rows: ClientIdentityRow[] }) {
  const missing = rows.filter((r) => r.state === "missing").length
  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Identity</PanelTitle>
        <PanelDescription>
          {missing === 0
            ? "Linked in every system the app reads."
            : `${missing} ${missing === 1 ? "system has" : "systems have"} no link to this client.`}
        </PanelDescription>
      </PanelHeader>
      <PanelContent>
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.system} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
              <div className="flex w-full items-center gap-2 sm:w-48 sm:shrink-0">
                <span className="text-sm font-semibold">{r.system}</span>
                <StatusPill tone={STATE[r.state].tone} label={STATE[r.state].label} size="sm" />
              </div>
              <div className="min-w-0 flex-1 text-sm">
                {r.items.length > 0 ? (
                  <ul className="space-y-0.5">
                    {r.items.map((item, i) => (
                      <li key={`${i}-${item}`} className="break-words">
                        {item}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">{r.note}</p>
                )}
              </div>
              <Link href={r.fixHref} className="shrink-0 text-sm font-medium underline underline-offset-4">
                {r.fixLabel}
              </Link>
            </li>
          ))}
        </ul>
      </PanelContent>
    </Panel>
  )
}
