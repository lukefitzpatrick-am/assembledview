"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useToast } from "@/components/ui/use-toast"
import { CHASE_KIND_LABEL, chaseOpensOn, type ChaseView } from "@/lib/finance/monthEnd/chase"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

/**
 * FIN5 (Q771-774): what to chase this month, Mine first. "Draft email" saves
 * the chaser into the person's own Outlook Drafts; they send it from Outlook.
 */
export function MonthEndChaseCard({ month }: { month: string }) {
  const { toast } = useToast()
  const [data, setData] = useState<ChaseView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState<"mine" | "all" | null>(null)
  const [drafting, setDrafting] = useState<number | null>(null)
  const [saved, setSaved] = useState<Record<number, string | true>>({})

  useEffect(() => {
    const abort = new AbortController()
    setError(null)
    setSaved({})
    setData(null)
    void (async () => {
      try {
        const res = await fetch(`/api/finance/month-end/chase?month=${month}`, { signal: abort.signal })
        const body = (await res.json()) as ChaseView & { message?: string }
        if (!res.ok) throw new Error(body.message ?? "Could not load the chase list.")
        setData(body)
      } catch (err) {
        if (abort.signal.aborted) return
        setError(err instanceof Error ? err.message : "Could not load the chase list.")
      }
    })()
    return () => abort.abort()
  }, [month])

  const hasMine = data?.clients.some((c) => c.mine) ?? false
  // Q771: open on Mine when the person owns or backs up a client on the list; their pick stands after that.
  const shown = scope ?? (hasMine ? "mine" : "all")
  const clients = useMemo(() => (data?.clients ?? []).filter((c) => shown === "all" || c.mine), [data, shown])

  const draft = useCallback(
    async (clientId: number, clientName: string) => {
      setDrafting(clientId)
      try {
        const res = await fetch("/api/finance/month-end/chase/draft", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ month, clientId }),
        })
        const body = (await res.json().catch(() => ({}))) as { message?: string; webLink?: string | null }
        if (!res.ok) throw new Error(body.message ?? "Could not save the draft.")
        setSaved((s) => ({ ...s, [clientId]: body.webLink ?? true }))
        toast({ title: `Draft saved for ${clientName}`, description: "It is in your Outlook Drafts. Check it, then send it from Outlook." })
      } catch (err) {
        toast({ title: "Draft not saved", description: err instanceof Error ? err.message : "Could not save the draft.", variant: "destructive" })
      } finally {
        setDrafting(null)
      }
    },
    [month, toast],
  )

  const beforeOpen = getMelbourneTodayISO() < chaseOpensOn(month)

  return (
    <Card className="mb-4">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">To chase</CardTitle>
        {data && data.clients.length > 0 ? (
          <div className="flex gap-1" role="group" aria-label="Show clients">
            {(["mine", "all"] as const).map((s) => (
              <Button key={s} size="sm" variant={shown === s ? "default" : "outline"} aria-pressed={shown === s} onClick={() => setScope(s)}>
                {s === "mine" ? "Mine" : "All"}
              </Button>
            ))}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {error ? (
          <p role="alert" className="text-status-critical-fg">
            {error}
          </p>
        ) : null}
        {!data && !error ? (
          <p role="status" className="text-muted-foreground">
            Loading
          </p>
        ) : null}
        {beforeOpen ? <p className="text-xs text-muted-foreground">Items for this month show from the 10th (PO check day). Until then only the sign-off for last month is listed.</p> : null}
        {data?.abovePlanFailed ? <p className="text-xs text-status-critical-fg">The above-plan check could not load. Everything else on this card is current.</p> : null}
        {data && clients.length === 0 ? (
          <p className="text-muted-foreground">{shown === "mine" ? "Nothing to chase on your clients." : "Nothing to chase."}</p>
        ) : null}
        {clients.map((c) => {
          const done = saved[c.clientId]
          return (
            <div key={c.clientId} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{c.clientName}</p>
                  <p className="text-xs text-muted-foreground">
                    Finance owner: {c.ownerName ?? "none"}. To: {c.to.join(", ") || "nobody yet"}
                    {c.cc.length ? `. Cc: ${c.cc.join(", ")}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {typeof done === "string" ? (
                    <a className="text-xs underline" href={done} target="_blank" rel="noreferrer">
                      Open draft in Outlook
                    </a>
                  ) : done ? (
                    <span className="text-xs text-muted-foreground">Saved to Drafts</span>
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Draft email for ${c.clientName}`}
                    disabled={drafting != null || c.to.length === 0}
                    disabledReason={c.to.length === 0 ? "No account lead, publisher or finance owner to send to" : undefined}
                    onClick={() => void draft(c.clientId, c.clientName)}
                  >
                    {drafting === c.clientId ? "Saving" : "Draft email"}
                  </Button>
                </div>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {c.items.map((i, idx) => (
                  <li key={`${i.kind}-${i.mbaNumber ?? ""}-${idx}`}>
                    <span className="font-medium">{CHASE_KIND_LABEL[i.kind]}:</span> {i.text}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
