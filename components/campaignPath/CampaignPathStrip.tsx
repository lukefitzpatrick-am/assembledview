"use client"

/**
 * Campaign path phase C: Brief, Set up, Plan, Build, Review, Live, Report, with
 * the step the campaign is on (Q310). Sits on the campaign page and the plan
 * edit page header, beside the status (it never changes the status). Staff
 * tick Brief confirmed, Response presented, Peer reviewed (optional) and Close
 * campaign here. Shows nothing while the switch is off or the read fails.
 */
import { Check } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/use-toast"
import type { CampaignPath, PathAction, PathStepState } from "@/lib/campaignPath/strip"
import { clientFeatureOn } from "@/lib/features/client"
import { cn } from "@/lib/utils"

type PathView = CampaignPath & { mba: string; latestVersion: number | null }

const STATE_TEXT: Record<PathStepState, string> = {
  done: "Done",
  now: "Now",
  todo: "To do",
  not_ticked: "Not done",
  before_av: "Before AV",
}

export function CampaignPathStrip({ mbaNumber }: { mbaNumber: string }) {
  const on = clientFeatureOn("campaign_path_strip")
  const [path, setPath] = useState<PathView | null>(null)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState("")
  const url = `/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/path`

  const load = useCallback(async () => {
    const res = await fetch(url).catch(() => null)
    const body = res?.ok ? ((await res.json().catch(() => null)) as { path?: PathView } | null) : null
    setPath(body?.path ?? null)
  }, [url])

  useEffect(() => {
    if (on) void load()
  }, [on, load])

  const press = async (a: PathAction) => {
    setBusy(true)
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mark: a.mark, on: a.on, versionNumber: a.versionNumber }),
      })
      const body = (await res.json().catch(() => ({}))) as { path?: PathView; error?: string }
      if (res.ok && body.path) {
        setPath(body.path)
        setSaid(`Saved: ${a.label}`)
      }
      else {
        toast({ variant: "destructive", title: "Not saved", description: body.error || "Could not save. Try again." })
        void load()
      }
    } catch {
      toast({ variant: "destructive", title: "Not saved", description: "Could not save. Try again." })
    } finally {
      setBusy(false)
    }
  }

  if (!on || !path) return null
  const actions = path.steps.flatMap((s) => s.actions)
  return (
    <section aria-label="Campaign path" className="w-full space-y-2">
      {path.cancelled ? <p className="text-sm text-muted-foreground">Cancelled: the steps stop here.</p> : path.closed ? <p className="text-sm text-muted-foreground">Closed.</p> : null}
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {path.steps.map((s, i) => (
          <li
            key={s.key}
            aria-current={s.state === "now" ? "step" : undefined}
            className={cn(
              "min-w-0 rounded-card border bg-card px-3 py-2 text-xs",
              s.state === "now" ? "border-foreground" : "border-border",
              (s.state === "todo" || s.state === "before_av") && "text-muted-foreground",
            )}
          >
            <p className="flex items-center gap-1 font-medium text-foreground">
              {s.state === "done" ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
              <span>
                {i + 1}. {s.label}
              </span>
            </p>
            <p className="text-muted-foreground">{STATE_TEXT[s.state]}</p>
            {s.detail && s.state !== "before_av" ? <p className="truncate text-muted-foreground" title={s.detail}>{s.detail}</p> : null}
          </li>
        ))}
      </ol>
      {actions.length > 0 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Campaign path ticks">
          {actions.map((a) => (
            <Button
              key={`${a.mark}-${a.on}`}
              aria-label={`${a.label} (${path.steps.find((s) => s.actions.includes(a))?.label ?? ""} step)`}
              type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={busy} onClick={() => void press(a)}>
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </section>
  )
}
