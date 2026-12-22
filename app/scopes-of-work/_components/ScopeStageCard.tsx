"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { MonthField } from "@/components/ui/month-field"
import { DateInput } from "@/components/ui/date-input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/use-toast"
import { formatDateLong } from "@/lib/format/date"
import { formatScopeMonth } from "@/lib/scopes/scopeListHelpers"
import { isClosedStage, resolveScopeStage, SCOPE_STAGE_MOVES, wasSigned, type ScopeStage } from "@/lib/scopes/scopeStage"

export type ScopeStageFields = {
  id: number
  project_status?: string | null
  signed_by_name?: string | null
  signed_on?: string | null
  signed_file_url?: string | null
  signed_marked_by?: string | null
  closed_on?: string | null
  closed_reason?: string | null
  versions?: Array<{ version: number; created_at: string; created_by: string | null }>
}

const MOVE_LABEL: Record<ScopeStage, string> = {
  Draft: "Back to draft",
  "With client": "Mark sent to client",
  Signed: "Mark signed",
  Live: "Mark live",
  Completed: "Mark completed",
  Cancelled: "Cancel scope",
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  )
}

/** Stage, sign-off and close details, the next-stage form, and earlier versions. */
export function ScopeStageCard({
  scope,
  onChanged,
  onDownloadVersion,
}: {
  scope: ScopeStageFields
  onChanged: (next: Record<string, unknown>) => void
  onDownloadVersion: (version: number) => void
}) {
  const stage = resolveScopeStage(scope.project_status) ?? "Draft"
  const [to, setTo] = useState<ScopeStage | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFields((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!to) return
    setSaving(true)
    try {
      const res = await fetch(`/api/scopes-of-work/${scope.id}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, ...fields }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || "Could not change the stage")
      onChanged(data)
      setTo(null)
      setFields({})
      toast({ title: `Scope is now ${to}` })
    } catch (err) {
      toast({ title: "Stage not changed", description: err instanceof Error ? err.message : String(err), variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  const moves = SCOPE_STAGE_MOVES[stage]

  return (
    <Card className="rounded-card border border-border shadow-e1">
      <CardHeader>
        <CardTitle className="text-base">Stage and sign-off</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="space-y-2">
          <Row label="Stage">{stage}</Row>
          {scope.signed_by_name ? (
            <Row label="Signed">
              {scope.signed_by_name}, {formatDateLong(scope.signed_on)}
              {scope.signed_file_url ? (
                <>
                  {" · "}
                  <a className="underline" href={scope.signed_file_url} target="_blank" rel="noopener noreferrer">
                    signed copy
                  </a>
                </>
              ) : null}
              {scope.signed_marked_by ? <span className="block text-xs text-muted-foreground">marked by {scope.signed_marked_by}</span> : null}
            </Row>
          ) : null}
          {scope.closed_on ? (
            <Row label="Last billed month">
              {formatScopeMonth(String(scope.closed_on).slice(0, 7))}
              {scope.closed_reason ? <span className="block text-xs text-muted-foreground">{scope.closed_reason}</span> : null}
            </Row>
          ) : null}
        </div>

        {moves.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {moves.map((m) => (
              <Button
                key={m}
                type="button"
                size="sm"
                variant={to === m ? "default" : "outline"}
                aria-pressed={to === m}
                onClick={() => {
                  setTo(to === m ? null : m)
                  setFields({})
                }}
              >
                {MOVE_LABEL[m]}
              </Button>
            ))}
          </div>
        ) : null}

        {to ? (
          <form className="space-y-3 rounded-card bg-muted/40 p-3" onSubmit={(e) => void submit(e)}>
            {to === "Signed" ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="signed_by_name">Signed for the client by</Label>
                  <Input id="signed_by_name" required value={fields.signed_by_name ?? ""} onChange={set("signed_by_name")} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="signed_on">Date signed</Label>
                  <DateInput id="signed_on" required value={fields.signed_on ?? ""} onValueChange={(v) => setFields((f) => ({ ...f, signed_on: v }))} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="signed_file_url">Link to the signed copy (SharePoint)</Label>
                  <Input id="signed_file_url" type="url" required placeholder="https://" value={fields.signed_file_url ?? ""} onChange={set("signed_file_url")} />
                </div>
              </>
            ) : null}
            {isClosedStage(to) ? (
              <>
                {wasSigned(stage) ? (
                  <div className="space-y-1">
                    <Label htmlFor="closed_month">Last month that bills</Label>
                    <MonthField id="closed_month" required value={fields.closed_month ?? ""} onValueChange={(v) => setFields((f) => ({ ...f, closed_month: v }))} />
                    <p className="text-xs text-muted-foreground">Months up to and including this one stay in finance. Later months stop.</p>
                  </div>
                ) : (
                  <p className="text-muted-foreground">It was never signed, so nothing bills.</p>
                )}
                <div className="space-y-1">
                  <Label htmlFor="closed_reason">{to === "Cancelled" ? "Why it was cancelled" : "Note (optional)"}</Label>
                  <Textarea id="closed_reason" required={to === "Cancelled"} value={fields.closed_reason ?? ""} onChange={set("closed_reason")} />
                </div>
              </>
            ) : null}
            {to === "With client" ? (
              <p className="text-muted-foreground">From now on, saving a change keeps this version and makes a new one.</p>
            ) : null}
            {to === "Signed" || to === "Live" ? (
              <p className="text-muted-foreground">The billing schedule goes into booked finance.</p>
            ) : null}
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={saving}>
                {MOVE_LABEL[to]}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setTo(null)}>
                Never mind
              </Button>
            </div>
          </form>
        ) : null}

        {scope.versions && scope.versions.length > 0 ? (
          <div className="space-y-2 border-t border-border pt-3">
            <p className="font-medium">Earlier versions</p>
            <ul className="space-y-1">
              {scope.versions.map((v) => (
                <li key={v.version} className="flex items-center justify-between gap-4">
                  <span>
                    Version {v.version}
                    <span className="text-muted-foreground"> · replaced {formatDateLong(v.created_at)}{v.created_by ? ` by ${v.created_by}` : ""}</span>
                  </span>
                  <Button type="button" size="sm" variant="outline" aria-label={`PDF of version ${v.version}`} onClick={() => onDownloadVersion(v.version)}>
                    PDF
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
