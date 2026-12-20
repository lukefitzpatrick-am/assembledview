"use client"

/**
 * Retainers (R2, Q240-249, Q736-739). Admins only. One card per media retainer (Q240 option A):
 * amount and billing frequency, first and last month, next bill, amount history. New retainer can
 * start from the client's newest agreement draft (Q738); a person checks it and saves. Amounts
 * change from a month and never an invoiced one (Q245); retainers are archived, never deleted.
 */
import { useCallback, useEffect, useMemo, useState } from "react"

import { AdminGuard } from "@/components/guards/AdminGuard"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { Combobox, ComboboxModalProvider } from "@/components/ui/combobox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/components/ui/use-toast"
import { useConfirm } from "@/hooks/use-confirm"
import { addMonthsISO } from "@/lib/dates/civil"
import { getMelbourneMonthISO } from "@/lib/dates/melbourne"
import { formatAUD } from "@/lib/format/money"
import { RETAINER_FREQUENCY_MONTHS, retainerBilledCents, type RetainerFrequency, type RetainerRecord } from "@/lib/finance/retainers/schedule"
import { percentOf } from "@/lib/money"

type Row = RetainerRecord & {
  clientName: string
  noticeDays: number | null
  rollsOver: boolean
  reviewEveryMonths: number | null
  note: string | null
  amountHistory: { id: number; fromMonth: string; amountCents: number; atRiskCents: number; reason: string; createdBy: string; createdAt: string }[]
  lastInvoicedMonth: string | null
}
type Load = { status: "loading" } | { status: "error" } | { status: "ok"; ready: boolean; rows: Row[] }
type Filter = "active" | "ending" | "ended" | "archived"

const FREQ_LABEL: Record<RetainerFrequency, string> = { monthly: "a month", quarterly: "a quarter", annual: "a year" }
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const monthLabel = (m: string | null) => (m ? `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : "")
const money = (cents: number) => formatAUD(cents / 100)

function stateOf(r: Row, now: string): Filter | "not_started" {
  if (r.archived) return "archived"
  if (r.endMonth && r.endMonth < now) return "ended"
  if (r.startMonth > now) return "not_started"
  return r.endMonth && r.endMonth <= addMonthsISO(now, 3) ? "ending" : "active"
}

/** The next month (from this one, within 3 years) the retainer bills, and what. */
function nextBill(r: Row, now: string): { month: string; cents: number } | null {
  for (let i = 0; i < 36; i++) {
    const month = addMonthsISO(now, i)
    const cents = retainerBilledCents(r, month)
    if (cents > 0) return { month, cents }
  }
  return null
}

function RetainersPage() {
  const { toast } = useToast()
  const { confirm, confirmDialog } = useConfirm()
  const [load, setLoad] = useState<Load>({ status: "loading" })
  const [filter, setFilter] = useState<Filter>("active")
  const [dialog, setDialog] = useState<null | { kind: "new" } | { kind: "amount" | "terms"; row: Row }>(null)
  const now = useMemo(() => getMelbourneMonthISO(), [])

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/retainers", { credentials: "include", cache: "no-store" })
      if (!res.ok) return setLoad({ status: "error" })
      const json = (await res.json()) as { ready: boolean; retainers: Row[] }
      setLoad({ status: "ok", ready: json.ready, rows: json.retainers })
    } catch {
      setLoad({ status: "error" })
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const send = async (url: string, body: Record<string, unknown>, done: string) => {
    let res: Response
    try {
      res = await fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    } catch {
      toast({ title: "Not saved", description: "No connection. Try again.", variant: "destructive" })
      return false
    }
    const json = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) {
      toast({ title: "Not saved", description: json.error ?? "Try again.", variant: "destructive" })
      return false
    }
    toast({ title: done })
    setDialog(null)
    await refresh()
    return true
  }

  const rows = load.status === "ok" ? load.rows : []
  const counts = { active: 0, ending: 0, ended: 0, archived: 0 }
  for (const r of rows) {
    const s = stateOf(r, now)
    counts[s === "not_started" ? "active" : s] += 1
  }
  const shown = rows
    .filter((r) => {
      const s = stateOf(r, now)
      return (s === "not_started" ? "active" : s) === filter
    })
    .sort((a, b) => a.clientName.localeCompare(b.clientName, "en-AU"))

  return (
    <PageShell>
      <PageHeader
        title="Media retainers"
        lede="The monthly fee a client pays us to manage their media, from the media services agreement. Amounts are ex GST. A change starts from a month and never changes an invoiced one."
        actions={
          load.status === "ok" && load.ready ? <Button onClick={() => setDialog({ kind: "new" })}>New retainer</Button> : null
        }
      />
      {load.status === "loading" ? <LoadingState rows={6} /> : null}
      {load.status === "error" ? <ErrorState message="The retainers could not be loaded." onRetry={() => void refresh()} /> : null}
      {load.status === "ok" && !load.ready ? (
        <p className="rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">
          Run SQL 0178 first. Until then each client&apos;s retainer is the figure on its client form.
        </p>
      ) : null}
      {load.status === "ok" && load.ready ? (
        <div className="space-y-4">
          <Segmented value={filter} onValueChange={(v) => setFilter(v as Filter)} aria-label="Show">
            <SegmentedItem value="active">Active ({counts.active})</SegmentedItem>
            <SegmentedItem value="ending">Ending in 90 days ({counts.ending})</SegmentedItem>
            <SegmentedItem value="ended">Ended ({counts.ended})</SegmentedItem>
            <SegmentedItem value="archived">Archived ({counts.archived})</SegmentedItem>
          </Segmented>
          {shown.length === 0 ? <EmptyState title="No retainers here" message="Pick another filter, or add a new retainer." /> : null}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((r) => (
              <RetainerCard
                key={r.id}
                row={r}
                now={now}
                onAmount={() => setDialog({ kind: "amount", row: r })}
                onTerms={() => setDialog({ kind: "terms", row: r })}
                onArchive={async () => {
                  const ok = await confirm({
                    title: `Archive ${r.clientName}'s retainer?`,
                    description: "It bills nothing from now on. Its amounts and every invoice stay.",
                    confirmLabel: "Archive",
                  })
                  if (ok) await send(`/api/retainers/${r.id}`, { action: "archive" }, "Retainer archived")
                }}
              />
            ))}
          </div>
        </div>
      ) : null}
      {dialog?.kind === "new" ? <NewRetainerDialog now={now} onClose={() => setDialog(null)} onSave={(body) => send("/api/retainers", body, "Retainer saved")} /> : null}
      {dialog?.kind === "amount" ? (
        <AmountDialog row={dialog.row} now={now} onClose={() => setDialog(null)} onSave={(body) => send(`/api/retainers/${dialog.row.id}`, { action: "amount", ...body }, "New amount saved")} />
      ) : null}
      {dialog?.kind === "terms" ? (
        <TermsDialog row={dialog.row} onClose={() => setDialog(null)} onSave={(body) => send(`/api/retainers/${dialog.row.id}`, { action: "terms", ...body }, "Terms saved")} />
      ) : null}
      {confirmDialog}
    </PageShell>
  )
}

function RetainerCard({ row: r, now, onAmount, onTerms, onArchive }: { row: Row; now: string; onAmount: () => void; onTerms: () => void; onArchive: () => void }) {
  const current = [...r.amountHistory].reverse().find((a) => a.fromMonth <= (now < r.startMonth ? r.startMonth : now)) ?? r.amountHistory[0]
  const next = nextBill(r, now)
  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-card p-4">
      <header>
        <h2 className="text-base font-semibold">{r.clientName}</h2>
        <p className="text-xs text-muted-foreground">{r.label}</p>
      </header>
      {current ? (
        <p className="text-sm">
          <span className="text-lg font-semibold tabular-nums">{money(current.amountCents)}</span> {FREQ_LABEL[r.billingFrequency]}
          {current.atRiskCents > 0 ? <span className="text-muted-foreground">, {money(current.atRiskCents)} of it at risk</span> : null}
        </p>
      ) : null}
      <dl className="grid grid-cols-[8rem_1fr] gap-x-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">First month</dt>
        <dd>{monthLabel(r.startMonth)}</dd>
        <dt className="text-muted-foreground">Last month</dt>
        <dd>{r.endMonth ? monthLabel(r.endMonth) : r.rollsOver ? "No end, rolls over" : "No end set"}</dd>
        <dt className="text-muted-foreground">Next invoice</dt>
        <dd>{next ? `${monthLabel(next.month)}, ${money(next.cents)}` : "None"}</dd>
        <dt className="text-muted-foreground">Last invoiced</dt>
        <dd>{r.lastInvoicedMonth ? monthLabel(r.lastInvoicedMonth) : "None yet"}</dd>
        {r.noticeDays ? (
          <>
            <dt className="text-muted-foreground">Notice</dt>
            <dd>{r.noticeDays} days</dd>
          </>
        ) : null}
      </dl>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Amount history ({r.amountHistory.length})</summary>
        <ul className="mt-2 space-y-1.5">
          {r.amountHistory.map((a) => (
            <li key={a.id}>
              From {monthLabel(a.fromMonth)}: {money(a.amountCents)}
              {a.atRiskCents > 0 ? ` (${money(a.atRiskCents)} at risk)` : ""}. {a.reason}{" "}
              <span className="text-muted-foreground">
                {a.createdBy}, {a.createdAt.slice(0, 10)}
              </span>
            </li>
          ))}
        </ul>
        {r.note ? <p className="mt-2 text-muted-foreground">{r.note}</p> : null}
      </details>
      {r.archived ? null : (
        <div className="mt-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onAmount}>
            Change amount
          </Button>
          <Button size="sm" variant="outline" onClick={onTerms}>
            Terms and end
          </Button>
          <Button size="sm" variant="ghost" onClick={onArchive}>
            Archive
          </Button>
        </div>
      )}
    </section>
  )
}

function FrequencyPicker({ value, onChange }: { value: RetainerFrequency; onChange: (v: RetainerFrequency) => void }) {
  return (
    <Segmented value={value} onValueChange={(v) => onChange(v as RetainerFrequency)} aria-label="Billing frequency">
      <SegmentedItem value="monthly">Monthly</SegmentedItem>
      <SegmentedItem value="quarterly">Quarterly</SegmentedItem>
      <SegmentedItem value="annual">Annual</SegmentedItem>
    </Segmented>
  )
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

type Save = (body: Record<string, unknown>) => Promise<boolean>

function NewRetainerDialog({ now, onClose, onSave }: { now: string; onClose: () => void; onSave: Save }) {
  const { toast } = useToast()
  const [clients, setClients] = useState<{ value: string; label: string }[]>([])
  const [f, setF] = useState({
    clientId: "",
    startMonth: now,
    endMonth: "",
    billingFrequency: "monthly" as RetainerFrequency,
    amount: "",
    atRisk: "",
    noticeDays: "",
    rollsOver: true,
    reason: "",
  })
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((d) => ({ ...d, [k]: v }))
  useEffect(() => {
    void fetch("/api/clients", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: { id: number; mp_client_name?: string; archived_at?: string | null }[]) =>
        setClients(list.filter((c) => !c.archived_at).map((c) => ({ value: String(c.id), label: c.mp_client_name ?? `Client ${c.id}` }))),
      )
      .catch(() => setClients([]))
  }, [])

  const fromContract = async () => {
    const res = await fetch(`/api/retainers/from-contract?clientId=${f.clientId}`, { credentials: "include" })
    const json = (await res.json().catch(() => ({}))) as {
      terms?: { monthlyFee: number; atRiskPct: number | null; startMonth: string | null; endMonth: string | null; noticeDays: number | null; rollsOver: boolean; signed: boolean } | null
    }
    const t = json.terms
    if (!res.ok || !t) {
      toast({ title: "No contract terms", description: "This client has no agreement draft with a retainer. Fill the form by hand." })
      return
    }
    setF((d) => ({
      ...d,
      startMonth: t.startMonth ?? d.startMonth,
      endMonth: t.endMonth ?? "",
      billingFrequency: "monthly",
      amount: String(t.monthlyFee),
      atRisk: t.atRiskPct ? String(percentOf(t.monthlyFee, t.atRiskPct)) : "",
      noticeDays: t.noticeDays ? String(t.noticeDays) : "",
      rollsOver: t.rollsOver,
      reason: t.signed ? "From the signed media services agreement." : "From the agreement draft (not signed yet).",
    }))
    toast({ title: "Filled from the contract", description: "Check each figure before you save." })
  }

  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-w-lg">
        <ComboboxModalProvider>
          <DialogHeader>
            <DialogTitle>New media retainer</DialogTitle>
            <DialogDescription>Amounts are ex GST, for each billing period. Nothing bills until you save.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Field id="r-client" label="Client">
              <div className="flex gap-2">
                <Combobox id="r-client" options={clients} value={f.clientId} onValueChange={(v) => set("clientId", v)} placeholder="Pick a client" />
                <Button type="button" variant="outline" disabled={!f.clientId} onClick={() => void fromContract()}>
                  Start from the signed contract
                </Button>
              </div>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="r-start" label="First month">
                <Input id="r-start" type="month" placeholder="YYYY-MM" value={f.startMonth} onChange={(e) => set("startMonth", e.target.value)} />
              </Field>
              <Field id="r-end" label="Last month" hint="Blank for no end.">
                <Input id="r-end" type="month" placeholder="YYYY-MM" value={f.endMonth} onChange={(e) => set("endMonth", e.target.value)} />
              </Field>
            </div>
            <Field id="r-freq" label="Billing frequency" hint="Quarterly and annual bill in the first month and every 3 or 12 months after.">
              <FrequencyPicker value={f.billingFrequency} onChange={(v) => set("billingFrequency", v)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="r-amount" label={`Amount ${FREQ_LABEL[f.billingFrequency]} ($)`}>
                <Input id="r-amount" inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} />
              </Field>
              <Field id="r-risk" label="Of it, held at risk ($)" hint="For a performance payment. Blank for none.">
                <Input id="r-risk" inputMode="decimal" value={f.atRisk} onChange={(e) => set("atRisk", e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="r-notice" label="Notice (days)">
                <Input id="r-notice" inputMode="numeric" value={f.noticeDays} onChange={(e) => set("noticeDays", e.target.value)} />
              </Field>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <Switch checked={f.rollsOver} onCheckedChange={(v) => set("rollsOver", v)} aria-label="Rolls over" />
                Rolls over at the end of the term
              </label>
            </div>
            <Field id="r-reason" label="Reason or source">
              <Input id="r-reason" value={f.reason} onChange={(e) => set("reason", e.target.value)} placeholder="For example: signed media services agreement, 1 Feb 2027" />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              disabled={busy || !f.clientId || !f.amount || !f.reason.trim()}
              onClick={async () => {
                setBusy(true)
                await onSave({
                  clientId: Number(f.clientId),
                  startMonth: f.startMonth,
                  endMonth: f.endMonth || null,
                  billingFrequency: f.billingFrequency,
                  amount: f.amount,
                  atRisk: f.atRisk || 0,
                  noticeDays: f.noticeDays ? Number(f.noticeDays) : null,
                  rollsOver: f.rollsOver,
                  reason: f.reason,
                })
                setBusy(false)
              }}
            >
              Save retainer
            </Button>
          </DialogFooter>
        </ComboboxModalProvider>
      </DialogContent>
    </Dialog>
  )
}

function AmountDialog({ row, now, onClose, onSave }: { row: Row; now: string; onClose: () => void; onSave: Save }) {
  const earliest = [row.startMonth, row.lastInvoicedMonth ? addMonthsISO(row.lastInvoicedMonth, 1) : row.startMonth, now].sort().at(-1)!
  const [f, setF] = useState({ fromMonth: earliest, amount: "", atRisk: "", reason: "" })
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((d) => ({ ...d, [k]: v }))
  const months = RETAINER_FREQUENCY_MONTHS[row.billingFrequency]
  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Change {row.clientName}&apos;s amount</DialogTitle>
          <DialogDescription>
            The new amount applies from the month you pick. The old amount stays in the history.
            {row.lastInvoicedMonth ? ` ${monthLabel(row.lastInvoicedMonth)} is already invoiced, so the earliest is ${monthLabel(earliest)}.` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field id="a-from" label="From month">
            <Input id="a-from" type="month" placeholder="YYYY-MM" min={earliest} value={f.fromMonth} onChange={(e) => set("fromMonth", e.target.value)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="a-amount" label={`Amount ${FREQ_LABEL[row.billingFrequency]} ($)`} hint={months > 1 ? `Billed every ${months} months.` : undefined}>
              <Input id="a-amount" inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} />
            </Field>
            <Field id="a-risk" label="Of it, held at risk ($)">
              <Input id="a-risk" inputMode="decimal" value={f.atRisk} onChange={(e) => set("atRisk", e.target.value)} />
            </Field>
          </div>
          <Field id="a-reason" label="Reason" hint="For example: variation letter of 3 March 2027, CPI rise.">
            <Input id="a-reason" value={f.reason} onChange={(e) => set("reason", e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || !f.amount || !f.reason.trim() || !f.fromMonth}
            onClick={async () => {
              setBusy(true)
              await onSave({ fromMonth: f.fromMonth, amount: f.amount, atRisk: f.atRisk || 0, reason: f.reason })
              setBusy(false)
            }}
          >
            Save new amount
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TermsDialog({ row, onClose, onSave }: { row: Row; onClose: () => void; onSave: Save }) {
  const [f, setF] = useState({
    endMonth: row.endMonth ?? "",
    billingFrequency: row.billingFrequency,
    noticeDays: row.noticeDays ? String(row.noticeDays) : "",
    rollsOver: row.rollsOver,
    note: row.note ?? "",
  })
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((d) => ({ ...d, [k]: v }))
  return (
    <Dialog open onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{row.clientName}: terms and end</DialogTitle>
          <DialogDescription>The last month still bills. The billing frequency can change only before the first invoice.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field id="t-end" label="Last month" hint="Blank for no end.">
            <Input id="t-end" type="month" placeholder="YYYY-MM" value={f.endMonth} onChange={(e) => set("endMonth", e.target.value)} />
          </Field>
          <Field id="t-freq" label="Billing frequency">
            <FrequencyPicker value={f.billingFrequency} onChange={(v) => set("billingFrequency", v)} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="t-notice" label="Notice (days)">
              <Input id="t-notice" inputMode="numeric" value={f.noticeDays} onChange={(e) => set("noticeDays", e.target.value)} />
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Switch checked={f.rollsOver} onCheckedChange={(v) => set("rollsOver", v)} aria-label="Rolls over" />
              Rolls over
            </label>
          </div>
          <Field id="t-note" label="Note">
            <Input id="t-note" value={f.note} onChange={(e) => set("note", e.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await onSave({ endMonth: f.endMonth || null, billingFrequency: f.billingFrequency, noticeDays: f.noticeDays ? Number(f.noticeDays) : null, rollsOver: f.rollsOver, reviewEveryMonths: row.reviewEveryMonths, note: f.note })
              setBusy(false)
            }}
          >
            Save terms
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function Page() {
  return (
    <AdminGuard>
      <RetainersPage />
    </AdminGuard>
  )
}
