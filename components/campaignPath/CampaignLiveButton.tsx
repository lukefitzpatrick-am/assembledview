"use client"

/**
 * Campaign path phase F: "Live" on the plan edit page (step 6). Staff only.
 *   - Pacing flags (switch pacing_digest_to_followers, Q320): the digest's flags for this campaign.
 *   - Optimisation log (switch campaign_optimisation_log, Q321): date, line, change, why, who.
 *   - Month end (switch campaign_month_end_card, Q323): proformas, delivery locked, invoiced. A view only.
 */
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { DateInput } from "@/components/ui/date-input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { BAND_LABEL, BILLING_LABEL, MONTH_END_ITEMS, MONTH_END_LABELS, OPTIMISATION_TEXT_MAX, pct, type billingSummary, type MonthEndItem, type MonthEndMarkView } from "@/lib/campaignPath/live"
import { melbourneParts } from "@/lib/dates/melbourne"
import { displayNameFromEmail } from "@/lib/email/address"
import { clientFeatureOn } from "@/lib/features/client"
import { formatDateShort } from "@/lib/format/date"
import { formatAUD } from "@/lib/format/money"
import type { DigestCampaignRow } from "@/lib/ops/digest/banding"
import { formatCivilDate } from "@/lib/dates/civil"

type Entry = { id: number; loggedOn: string; lineLabel: string | null; change: string; why: string; loggedBy: string }
type Line = { lineItemId: string; label: string }
type Card = { month: string; marks: MonthEndMarkView[]; aaFound: { name: string; webUrl: string } | null; billing: ReturnType<typeof billingSummary> }
type Data = {
  pacing?: { asOfDate: string; rows: DigestCampaignRow[] } | null
  log?: { entries: Entry[]; lines: Line[] }
  monthEnd?: { cards: Card[]; folder13Url: string | null; folderNote: string | null }
}

const base = (mba: string) => `/api/mediaplans/mba/${encodeURIComponent(mba)}/live`
const who = (email: string) => displayNameFromEmail(email) || email
const monthLabel = (m: string) => formatCivilDate(m, { month: "long", year: "numeric" })

async function get<T>(mba: string, part: string): Promise<T | { error: string }> {
  const res = await fetch(`${base(mba)}?part=${part}`).catch(() => null)
  const body = res ? ((await res.json().catch(() => ({}))) as T & { error?: string }) : ({} as { error?: string })
  return res?.ok ? (body as T) : { error: body.error || "Could not load this." }
}

export function CampaignLiveButton({ mbaNumber }: { mbaNumber: string }) {
  const pacingOn = clientFeatureOn("pacing_digest_to_followers")
  const logOn = clientFeatureOn("campaign_optimisation_log")
  const monthEndOn = clientFeatureOn("campaign_month_end_card")
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Data>({})
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const today = melbourneParts(new Date()).ymd
  const [form, setForm] = useState({ loggedOn: today, lineItemId: "", change: "", why: "" })

  if (!pacingOn && !logOn && !monthEndOn) return null

  const load = async () => {
    const [pacing, log, monthEnd] = await Promise.all([
      pacingOn ? get<{ pacing: Data["pacing"] }>(mbaNumber, "pacing") : null,
      logOn ? get<NonNullable<Data["log"]>>(mbaNumber, "log") : null,
      monthEndOn ? get<NonNullable<Data["monthEnd"]>>(mbaNumber, "month-end") : null,
    ])
    const errors = [pacing, log, monthEnd].flatMap((r) => (r && "error" in r ? [r.error] : []))
    setData({
      pacing: pacing && !("error" in pacing) ? pacing.pacing : undefined,
      log: log && !("error" in log) ? log : undefined,
      monthEnd: monthEnd && !("error" in monthEnd) ? monthEnd : undefined,
    })
    if (errors.length) setMessage(errors.join(" "))
  }

  const post = async (body: Record<string, unknown>, done: string) => {
    setBusy(true)
    const res = await fetch(base(mbaNumber), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    const out = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {}
    setBusy(false)
    if (!res?.ok) {
      setMessage(out.error || "Could not save that.")
      return false
    }
    setMessage(done)
    await load()
    return true
  }

  const addEntry = async () => {
    const ok = await post({ action: "log", ...form, lineItemId: form.lineItemId || null }, "Logged.")
    if (ok) setForm({ loggedOn: today, lineItemId: "", change: "", why: "" })
  }

  const tick = (month: string, item: MonthEndItem, on: boolean) =>
    void post({ action: "month_mark", month, item, on }, on ? `${MONTH_END_LABELS[item]} ticked.` : `${MONTH_END_LABELS[item]} unticked.`)

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true)
          setMessage("")
          void load()
        }}
      >
        Live
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Live campaign</DialogTitle>
            <DialogDescription>Staff only. Clients never see these flags, the log or the month-end card.</DialogDescription>
          </DialogHeader>

          {pacingOn ? (
            <section className="space-y-2" aria-labelledby="live-pacing-heading">
              <h3 id="live-pacing-heading" className="text-sm font-semibold">
                Pacing flags
              </h3>
              {data.pacing === null ? (
                <p className="text-sm text-muted-foreground">No pacing snapshot is stored yet.</p>
              ) : data.pacing && data.pacing.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Not in the pacing snapshot of {formatDateShort(data.pacing.asOfDate)} (not live, or no digital lines).</p>
              ) : data.pacing ? (
                <>
                  <ul className="space-y-1 text-sm">
                    {data.pacing.rows.map((r, i) => (
                      <li key={`${r.channel}-${i}`}>
                        <span className="font-medium">{BAND_LABEL[r.band]}</span>: {r.channel}, delivered {pct(r.deliveredPct)} with {pct(r.timeElapsedPct)} of the time gone
                        {r.daysLeft != null ? `, ${r.daysLeft} days left` : ""}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-muted-foreground">
                    As of {formatDateShort(data.pacing.asOfDate)}, the same snapshot the Tuesday and Friday digest reads.{" "}
                    <a className="underline underline-offset-4" href={`/pacing/campaign/${encodeURIComponent(mbaNumber)}`}>
                      Open pacing
                    </a>
                  </p>
                </>
              ) : null}
            </section>
          ) : null}

          {logOn ? (
            <section className="space-y-2" aria-labelledby="live-log-heading">
              <h3 id="live-log-heading" className="text-sm font-semibold">
                Optimisation log
              </h3>
              <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
                <label className="text-sm">
                  Date
                  <DateInput className="mt-1" max={today} value={form.loggedOn} onValueChange={(v) => setForm({ ...form, loggedOn: v })} />
                </label>
                <label className="text-sm">
                  Line
                  <select className="mt-1 block w-full rounded-md border px-2 py-1" value={form.lineItemId} onChange={(e) => setForm({ ...form, lineItemId: e.target.value })}>
                    <option value="">Whole campaign</option>
                    {data.log?.lines.map((l) => (
                      <option key={l.lineItemId} value={l.lineItemId}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block text-sm">
                What changed
                <Textarea className="mt-1" maxLength={OPTIMISATION_TEXT_MAX} value={form.change} placeholder="For example: Paused the two weakest ad sets." onChange={(e) => setForm({ ...form, change: e.target.value })} />
              </label>
              <label className="block text-sm">
                Why
                <Textarea className="mt-1" maxLength={OPTIMISATION_TEXT_MAX} value={form.why} placeholder="For example: CPM 40% over the line's target for a week." onChange={(e) => setForm({ ...form, why: e.target.value })} />
              </label>
              <Button type="button" size="sm" disabled={busy || !form.change.trim() || !form.why.trim()} onClick={() => void addEntry()}>
                Log it
              </Button>
              {data.log?.entries.length ? (
                <ul className="space-y-2 text-sm">
                  {data.log.entries.map((e) => (
                    <li key={e.id} className="rounded-md border px-3 py-2">
                      <div className="text-muted-foreground">
                        {formatDateShort(e.loggedOn)}, {e.lineLabel ?? "whole campaign"}, {who(e.loggedBy)}
                      </div>
                      <div>{e.change}</div>
                      <div className="text-muted-foreground">Why: {e.why}</div>
                      <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remove the entry of ${formatDateShort(e.loggedOn)}: ${e.change.slice(0, 40)}`} onClick={() => void post({ action: "archive_log", id: e.id }, "Removed. It stays in the record.")}>
                        Remove
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : data.log ? (
                <p className="text-sm text-muted-foreground">Nothing logged yet.</p>
              ) : null}
            </section>
          ) : null}

          {monthEndOn ? (
            <section className="space-y-2" aria-labelledby="live-month-end-heading">
              <h3 id="live-month-end-heading" className="text-sm font-semibold">
                Month end
              </h3>
              {data.monthEnd?.folderNote ? <p className="text-xs text-muted-foreground">13. Advertising Associates not read: {data.monthEnd.folderNote}</p> : null}
              {data.monthEnd && data.monthEnd.cards.length === 0 ? <p className="text-sm text-muted-foreground">The campaign hasn&apos;t started yet.</p> : null}
              {data.monthEnd?.cards.map((c) => (
                <fieldset key={c.month} className="space-y-1 rounded-md border px-3 py-2 text-sm">
                  <legend className="px-1 font-medium">{monthLabel(c.month)}</legend>
                  {MONTH_END_ITEMS.map((item) => {
                    const mark = c.marks.find((m) => m.item === item)
                    return (
                      <div key={item} className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={Boolean(mark)} disabled={busy} onChange={(e) => tick(c.month, item, e.target.checked)} />
                          {MONTH_END_LABELS[item]}
                        </label>
                        {mark ? <span className="text-muted-foreground">{who(mark.markedBy)}, {formatDateShort(melbourneParts(mark.markedAt).ymd)}</span> : null}
                        {item === "aa_proforma" && !mark && c.aaFound ? (
                          <span className="text-muted-foreground">
                            Found in 13:{" "}
                            <a className="underline underline-offset-4" href={c.aaFound.webUrl} target="_blank" rel="noreferrer">
                              {c.aaFound.name}
                            </a>
                          </span>
                        ) : null}
                      </div>
                    )
                  })}
                  <div>
                    Invoiced: {BILLING_LABEL[c.billing.state]}
                    {c.billing.state !== "not_approved" ? `, ${formatAUD(c.billing.totalDollars)} ex GST` : ""}.{" "}
                    <a className="underline underline-offset-4" href="/finance/invoicing">
                      Finance
                    </a>
                  </div>
                </fieldset>
              ))}
              <p className="text-xs text-muted-foreground">A view only: ticking never changes billing, schedules or Xero.</p>
            </section>
          ) : null}

          <p className="text-sm text-muted-foreground" role="status">
            {message}
          </p>
        </DialogContent>
      </Dialog>
    </>
  )
}
