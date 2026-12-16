"use client"

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"

import { FinanceSectionsShell } from "@/components/finance/sections/FinanceSectionsShell"
import { MonthEndChaseCard } from "@/components/finance/sections/monthEnd/MonthEndChaseCard"
import { MonthEndStepRail, MonthEndTileRow } from "@/components/finance/sections/monthEnd/MonthEndSteps"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/components/ui/use-toast"
import { addMonthsISO } from "@/lib/dates/civil"
import { BUSINESS_TZ, getMelbourneTodayISO } from "@/lib/dates/melbourne"
import {
  MONTH_END_FIRST_MONTH,
  SIGNOFF_ROLE_LABELS,
  type MonthEndClientRow,
  type MonthEndView,
  type SignoffRole,
} from "@/lib/finance/monthEnd/model"
import { buildMonthEndSteps, buildMonthEndTiles, startsOnMine } from "@/lib/finance/monthEnd/steps"
import { trueUpMonthLabel } from "@/lib/finance/trueUp/viewModel"
import { formatMoney } from "@/lib/format/money"
import { clientFeatureOn } from "@/lib/features/client"
import { fromCents } from "@/lib/money"

type Payload = MonthEndView & { signoffsReady: boolean }
type Show = "all" | "mine" | "to_fix" | "unsigned"

const money = (cents: number) => formatMoney(fromCents(cents))
const when = (iso: string) => new Date(iso).toLocaleString("en-AU", { timeZone: BUSINESS_TZ, dateStyle: "medium", timeStyle: "short" })

function monthOptions(today: string): string[] {
  const out: string[] = []
  for (let m = today.slice(0, 7); m >= MONTH_END_FIRST_MONTH; m = addMonthsISO(m, -1)) out.push(m)
  return out
}

function packLine(view: MonthEndView): string {
  if (!view.pack) return "Billing partner pack: not built yet (17th)."
  if (view.pack.status === "sent") return `Billing partner pack: sent${view.pack.sentAt ? ` ${when(view.pack.sentAt)}` : ""}.`
  return "Billing partner pack: built, not marked sent."
}

export function MonthEndPageClient() {
  const { toast } = useToast()
  const options = useMemo(() => monthOptions(getMelbourneTodayISO()), [])
  const [month, setMonth] = useState(options[0]!)
  const [show, setShow] = useState<Show>("all")
  /** Q652: a client finance owner starts on Mine, once; after that their pick stands. */
  const showPicked = useRef(false)
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<number | null>(null)
  const [signing, setSigning] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/finance/month-end?month=${month}`)
      const body = (await res.json()) as Payload & { message?: string }
      if (!res.ok) throw new Error(body.message ?? "Could not load month-end.")
      setData(body)
      if (!showPicked.current && startsOnMine(body)) setShow("mine")
      showPicked.current = true
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load month-end.")
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [month])

  useEffect(() => {
    void load()
  }, [load])

  const sign = useCallback(
    async (row: MonthEndClientRow, role: SignoffRole) => {
      setSigning(`${row.clientId}-${role}`)
      try {
        const res = await fetch("/api/finance/month-end/signoff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId: row.clientId, month, role }),
        })
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        if (!res.ok) throw new Error(body.message ?? "Could not sign off.")
        toast({ title: `${SIGNOFF_ROLE_LABELS[role]} signed off ${row.clientName}` })
        await load()
      } catch (err) {
        toast({ title: "Not signed", description: err instanceof Error ? err.message : "Could not sign off.", variant: "destructive" })
      } finally {
        setSigning(null)
      }
    },
    [load, month, toast],
  )

  const steps = useMemo(() => (data ? buildMonthEndSteps(data, getMelbourneTodayISO()) : []), [data])
  const tiles = useMemo(() => (data ? buildMonthEndTiles(data, steps) : null), [data, steps])

  const rows = useMemo(() => {
    const all = data?.rows ?? []
    if (show === "mine") return all.filter((r) => r.mine)
    if (show === "to_fix") return all.filter((r) => !r.reconciled)
    if (show === "unsigned") return all.filter((r) => !r.signoffs.owner || !r.signoffs.finance_lead)
    return all
  }, [data, show])

  return (
    <FinanceSectionsShell
      title="Month-end"
      headerNote="Ex GST. One row per client: this month's steps, then the reconciliation from July to the end of the month. Reconciled means every campaign is within $1 or has a written cause on the True-up report. The finance owner signs off first, then the finance lead."
      scopeBarFramed
      scopeBar={
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Month
            <select
              className="h-9 rounded-input border border-border bg-background px-2 text-sm text-foreground"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            >
              {options.map((m) => (
                <option key={m} value={m}>
                  {trueUpMonthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Show
            <select
              className="h-9 rounded-input border border-border bg-background px-2 text-sm text-foreground"
              value={show}
              onChange={(e) => {
                showPicked.current = true
                setShow(e.target.value as Show)
              }}
            >
              <option value="all">All clients</option>
              <option value="mine">Mine (I am the finance owner)</option>
              <option value="to_fix">Not reconciled</option>
              <option value="unsigned">Not signed off</option>
            </select>
          </label>
          {data ? (
            <p className="pb-2 text-xs text-muted-foreground">
              {data.totals.reconciled} of {data.totals.clients} clients reconciled. {data.totals.signedByBoth} signed off by both.{" "}
              {data.totals.campaignsToFix} campaign(s) to fix.
            </p>
          ) : null}
        </div>
      }
    >
      {error ? <p className="mb-4 text-sm text-status-critical-fg">{error}</p> : null}
      {data && tiles ? (
        <>
          <MonthEndTileRow tiles={tiles} />
          <MonthEndStepRail steps={steps} />
          <MonthEndChaseCard month={month} />
        </>
      ) : null}
      {data ? (
        <div className="mb-4 space-y-1 text-xs text-muted-foreground">
          <p>
            {packLine(data)} Reconciliation from {trueUpMonthLabel(data.fromMonth)} to {trueUpMonthLabel(data.month)}.
          </p>
          {!data.accountsEmailSet ? (
            <p className="text-status-critical-fg">
              The accounts team email address is not set, so Send to accounts will not send. Set ACCOUNTS_NOTIFY_EMAIL before the 26th.
            </p>
          ) : null}
          {!data.signoffsReady ? <p>Sign-offs need SQL 0164 run first. Everything else on this page works.</p> : null}
        </div>
      ) : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-6">
                <span className="sr-only">Show campaigns</span>
              </TableHead>
              <TableHead>Client</TableHead>
              <TableHead>Finance owner</TableHead>
              <TableHead className="text-right" title="Plans billing this month with a client purchase order number">PO</TableHead>
              {/* Q521: the flags are plan problems list items, hidden with that list. */}
              {clientFeatureOn("data_quality_plan_list") ? <TableHead className="text-right" title="Open Data quality flags">Flags</TableHead> : null}
              <TableHead className="text-right">Approved</TableHead>
              <TableHead className="text-right">Sent</TableHead>
              <TableHead className="text-right">In Xero</TableHead>
              <TableHead className="text-right">Booked to date</TableHead>
              <TableHead className="text-right">Billed to date</TableHead>
              <TableHead className="text-right">To fix</TableHead>
              <TableHead>Sign-off</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={clientFeatureOn("data_quality_plan_list") ? 12 : 11} className="text-sm text-muted-foreground">
                  No clients to show.
                </TableCell>
              </TableRow>
            ) : null}
            {rows.map((r) => (
              <Fragment key={r.clientId}>
                <TableRow>
                  <TableCell>
                    <button
                      type="button"
                      aria-expanded={open === r.clientId}
                      aria-label={`${open === r.clientId ? "Hide" : "Show"} campaigns for ${r.clientName}`}
                      onClick={() => setOpen(open === r.clientId ? null : r.clientId)}
                    >
                      {open === r.clientId ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                    </button>
                  </TableCell>
                  <TableCell className="font-medium">{r.clientName}</TableCell>
                  <TableCell>{r.ownerName ?? <span className="text-status-critical-fg">No owner</span>}</TableCell>
                  <TableCell className="num text-right">{r.plansInMonth ? `${r.plansWithPo} of ${r.plansInMonth}` : "-"}</TableCell>
                  {clientFeatureOn("data_quality_plan_list") ? <TableCell className="num text-right">{r.openFlags || "-"}</TableCell> : null}
                  <TableCell className="num text-right">{r.billing.total ? `${r.billing.approved} of ${r.billing.total}` : "-"}</TableCell>
                  <TableCell className="num text-right">{r.billing.total ? r.billing.sent : "-"}</TableCell>
                  <TableCell className="num text-right">{r.billing.total ? r.billing.inXero : "-"}</TableCell>
                  <TableCell className="num text-right">{money(r.bookedCents)}</TableCell>
                  <TableCell className="num text-right">{money(r.billedCents)}</TableCell>
                  <TableCell className="num text-right">{r.campaigns.length === 0 ? "No plan" : r.reconciled ? "Reconciled" : r.campaignsToFix}</TableCell>
                  <TableCell>
                    <SignoffCell row={r} ready={data?.signoffsReady === true} signing={signing} onSign={sign} />
                  </TableCell>
                </TableRow>
                {open === r.clientId ? (
                  <TableRow>
                    <TableCell />
                    <TableCell colSpan={11}>
                      <CampaignTable row={r} month={month} />
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      )}
    </FinanceSectionsShell>
  )
}

function SignoffCell({
  row,
  ready,
  signing,
  onSign,
}: {
  row: MonthEndClientRow
  ready: boolean
  signing: string | null
  onSign: (row: MonthEndClientRow, role: SignoffRole) => void
}) {
  const next: SignoffRole | null = !row.signoffs.owner ? "owner" : !row.signoffs.finance_lead ? "finance_lead" : null
  return (
    <div className="flex flex-col gap-1 text-xs">
      {(["owner", "finance_lead"] as const).map((role) => {
        const s = row.signoffs[role]
        return s ? (
          <span key={role}>
            {SIGNOFF_ROLE_LABELS[role]}: {s.signedByName ?? s.signedByEmail}, {when(s.signedAt)}
          </span>
        ) : null
      })}
      {next && ready && row.reconciled ? (
        <Button size="sm" variant="outline" disabled={signing != null} onClick={() => onSign(row, next)}>
          {signing === `${row.clientId}-${next}` ? "Signing" : `Sign as ${SIGNOFF_ROLE_LABELS[next].toLowerCase()}`}
        </Button>
      ) : null}
    </div>
  )
}

function CampaignTable({ row, month }: { row: MonthEndClientRow; month: string }) {
  if (row.campaigns.length === 0) return <p className="text-sm text-muted-foreground">No published campaigns in this window.</p>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Campaign</TableHead>
          <TableHead className="text-right">Booked to date</TableHead>
          <TableHead className="text-right" title="Supplier bills matched to this plan's lines">Supplier billed</TableHead>
          <TableHead className="text-right">Client billed</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Cause or fix</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {row.campaigns.map((c) => (
          <TableRow key={c.mbaNumber}>
            <TableCell>
              <span className="font-medium">{c.mbaNumber}</span> {c.campaignName}
            </TableCell>
            <TableCell className="num text-right">{money(c.bookedCents)}</TableCell>
            <TableCell className="num text-right">{c.supplierCents == null ? "-" : money(c.supplierCents)}</TableCell>
            <TableCell className="num text-right">{money(c.billedCents)}</TableCell>
            <TableCell className={c.needsAction ? "text-status-critical-fg" : undefined}>{c.statusLabel}</TableCell>
            <TableCell className="text-xs">
              {c.cause}
              {c.needsAction ? (
                <>
                  {" "}
                  <a className="underline" href={`/finance/reports/true-up?asOf=${month}`}>
                    Fix in True-up
                  </a>
                </>
              ) : null}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
