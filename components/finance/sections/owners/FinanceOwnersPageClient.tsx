"use client"

import { Fragment, useCallback, useEffect, useMemo, useState } from "react"

import { FinanceSectionsShell } from "@/components/finance/sections/FinanceSectionsShell"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/components/ui/use-toast"
import { formatDateShort } from "@/lib/format/date"
import { formatAUD } from "@/lib/format/money"
import {
  BILLING_TIMING_LABEL,
  INVOICE_GROUPING_LABEL,
  purchaseOrderFlag,
  type FinanceOwnerRow,
  type FinanceOwnersPayload,
} from "@/lib/finance/financeOwners"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"

type Filter = "all" | "unowned" | "flagged"

const selectClass = "h-9 rounded-input border border-border bg-background px-2 text-sm text-foreground"

/** What the row needs attention for: client details (blocks Approve) and the PO flag (never blocks). */
function rowFlags(row: FinanceOwnerRow, today: string): string[] {
  const flags: string[] = []
  if (row.missingDetails.length) flags.push(`No ${row.missingDetails.join(" or ")}: Approve is blocked`)
  const po = purchaseOrderFlag(row, today)
  if (po) flags.push(po)
  return flags
}

export function FinanceOwnersPageClient() {
  const { toast } = useToast()
  const [payload, setPayload] = useState<FinanceOwnersPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [savingClientId, setSavingClientId] = useState<number | null>(null)
  const [filter, setFilter] = useState<Filter>("all")
  const [search, setSearch] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/finance/owners")
      const body = (await res.json()) as FinanceOwnersPayload & { message?: string }
      if (!res.ok) throw new Error(body.message ?? "Could not load finance owners.")
      setPayload(body)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load finance owners.")
      setPayload(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** Send only the fields that changed (PUT /api/finance/owners). */
  const save = useCallback(
    async (row: FinanceOwnerRow, patch: Record<string, unknown>, done: string) => {
      setSavingClientId(row.clientId)
      try {
        const res = await fetch("/api/finance/owners", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: row.clientId, ...patch }),
        })
        const body = (await res.json().catch(() => ({}))) as { message?: string }
        if (!res.ok) throw new Error(body.message ?? "Could not save.")
        toast({ title: `${done} for ${row.clientName}` })
        await load()
      } catch (err) {
        toast({
          title: "Not saved",
          description: err instanceof Error ? err.message : "Could not save.",
          variant: "destructive",
        })
      } finally {
        setSavingClientId(null)
      }
    },
    [load, toast],
  )

  const sendPo = useCallback(
    async (row: FinanceOwnerRow, method: "POST" | "PATCH", body: Record<string, unknown>, done: string) => {
      setSavingClientId(row.clientId)
      try {
        const res = await fetch("/api/finance/owners/purchase-orders", {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
        const out = (await res.json().catch(() => ({}))) as { message?: string }
        if (!res.ok) throw new Error(out.message ?? "Could not save the PO.")
        toast({ title: `${done} for ${row.clientName}` })
        await load()
        return true
      } catch (err) {
        toast({
          title: "Not saved",
          description: err instanceof Error ? err.message : "Could not save the PO.",
          variant: "destructive",
        })
        return false
      } finally {
        setSavingClientId(null)
      }
    },
    [load, toast],
  )

  const today = getMelbourneTodayISO()
  const [openClientId, setOpenClientId] = useState<number | null>(null)
  const profileReady = payload?.ready === true && payload.profileReady

  const rows = useMemo(() => {
    if (!payload || payload.ready !== true) return []
    const q = search.trim().toLowerCase()
    return payload.rows.filter((row) => {
      if (filter === "unowned" && row.teamMemberId != null) return false
      if (filter === "flagged" && rowFlags(row, today).length === 0) return false
      if (q && !row.clientName.toLowerCase().includes(q)) return false
      return true
    })
  }, [payload, filter, search, today])

  const ownedCount = payload?.ready ? payload.rows.filter((r) => r.teamMemberId != null).length : 0
  const totalCount = payload?.ready ? payload.rows.length : 0

  return (
    <FinanceSectionsShell
      title="Billing profiles"
      headerNote="Each client's finance owner and backup, whether invoices need a PO, how invoices are grouped in the Xero import file, and the client's POs. A missing PO is a flag only; a missing legal name or ABN blocks Approve. Any admin can change it."
      scopeBarFramed
      scopeBar={
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Show
            <select
              className="h-9 rounded-input border border-border bg-background px-2 text-sm text-foreground"
              value={filter}
              onChange={(event) => setFilter(event.target.value as Filter)}
            >
              <option value="all">All clients</option>
              <option value="unowned">No owner yet</option>
              <option value="flagged">Needs attention</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Client
            <input
              className="h-9 rounded-input border border-border bg-background px-2 text-sm text-foreground"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search clients"
            />
          </label>
          {payload?.ready ? (
            <p className="pb-2 text-xs text-muted-foreground">
              {ownedCount} of {totalCount} clients have an owner
            </p>
          ) : null}
        </div>
      }
    >
      {error ? <p className="mb-4 text-sm text-status-critical-fg">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading</p> : null}
      {!loading && payload && payload.ready === false ? (
        <p className="text-sm text-muted-foreground">{payload.message}</p>
      ) : null}
      {!loading && payload?.ready ? (
        rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing in this view.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Client</TableHead>
                <TableHead>Finance owner</TableHead>
                {profileReady ? (
                  <>
                    <TableHead>Backup</TableHead>
                    <TableHead>Needs PO</TableHead>
                    <TableHead>Invoices</TableHead>
                    <TableHead>Needs attention</TableHead>
                    <TableHead>
                      <span className="sr-only">POs and billing timing</span>
                    </TableHead>
                  </>
                ) : null}
                <TableHead>Last changed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const busy = savingClientId === row.clientId
                const flags = rowFlags(row, today)
                const open = openClientId === row.clientId
                return (
                  <Fragment key={row.clientId}>
                    <TableRow>
                      <TableCell>{row.clientName}</TableCell>
                      <TableCell>
                        <MemberSelect
                          label={`Finance owner for ${row.clientName}`}
                          empty="No owner"
                          value={row.teamMemberId}
                          name={row.ownerName}
                          candidates={payload.candidates}
                          disabled={busy}
                          onChange={(id) =>
                            void save(row, { team_member_id: id }, id == null ? "Owner cleared" : "Owner saved")
                          }
                        />
                      </TableCell>
                      {profileReady ? (
                        <>
                          <TableCell>
                            <MemberSelect
                              label={`Backup finance owner for ${row.clientName}`}
                              empty="No backup"
                              value={row.backupTeamMemberId}
                              name={row.backupName}
                              candidates={payload.candidates}
                              disabled={busy}
                              onChange={(id) =>
                                void save(row, { backup_team_member_id: id }, id == null ? "Backup cleared" : "Backup saved")
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <input
                              type="checkbox"
                              aria-label={`${row.clientName} needs a PO on its invoices`}
                              className="h-4 w-4"
                              checked={row.poRequired}
                              disabled={busy}
                              onChange={(event) =>
                                void save(row, { po_required: event.target.checked }, "Needs PO saved")
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <select
                              aria-label={`Invoice grouping for ${row.clientName}`}
                              className={selectClass}
                              value={row.invoiceGrouping}
                              disabled={busy}
                              onChange={(event) =>
                                void save(row, { invoice_grouping: event.target.value }, "Invoice grouping saved")
                              }
                            >
                              {Object.entries(INVOICE_GROUPING_LABEL).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </TableCell>
                          <TableCell className="text-xs">
                            {flags.length ? (
                              <ul className="space-y-0.5 text-status-critical-fg">
                                {flags.map((flag) => (
                                  <li key={flag}>{flag}</li>
                                ))}
                              </ul>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-expanded={open}
                              aria-controls={open ? `billing-profile-${row.clientId}` : undefined}
                              onClick={() => setOpenClientId(open ? null : row.clientId)}
                            >
                              POs ({row.purchaseOrders.length})
                            </Button>
                          </TableCell>
                        </>
                      ) : null}
                      <TableCell className="text-xs text-muted-foreground">
                        {row.updatedAt
                          ? `${formatDateShort(row.updatedAt)}${row.updatedByName ? ` by ${row.updatedByName}` : ""}`
                          : "—"}
                      </TableCell>
                    </TableRow>
                    {profileReady && open ? (
                      <TableRow>
                        <TableCell colSpan={8} id={`billing-profile-${row.clientId}`} className="bg-surface-panel">
                          <ProfileDetail
                            row={row}
                            today={today}
                            busy={busy}
                            onTiming={(value) => void save(row, { billing_timing: value }, "Billing timing saved")}
                            onAdd={(body) => sendPo(row, "POST", { client_id: row.clientId, ...body }, "PO added")}
                            onArchive={(id) => void sendPo(row, "PATCH", { id, archive: true }, "PO archived")}
                          />
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        )
      ) : null}
    </FinanceSectionsShell>
  )
}

function MemberSelect(props: {
  label: string
  empty: string
  value: number | null
  name: string | null
  candidates: { id: number; name: string }[]
  disabled: boolean
  onChange: (id: number | null) => void
}) {
  return (
    <select
      aria-label={props.label}
      className={`${selectClass} min-w-44`}
      value={props.value == null ? "" : String(props.value)}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.target.value === "" ? null : Number(event.target.value))}
    >
      <option value="">{props.empty}</option>
      {props.candidates.map((member) => (
        <option key={member.id} value={String(member.id)}>
          {member.name}
        </option>
      ))}
      {props.value != null && !props.candidates.some((member) => member.id === props.value) ? (
        <option value={String(props.value)}>{props.name ?? "Inactive member"}</option>
      ) : null}
    </select>
  )
}

const EMPTY_PO = { po_number: "", amount: "", publisher: "", mba_number: "", starts_on: "", expires_on: "", notes: "" }

function ProfileDetail(props: {
  row: FinanceOwnerRow
  today: string
  busy: boolean
  onTiming: (value: string | null) => void
  onAdd: (body: typeof EMPTY_PO) => Promise<boolean>
  onArchive: (id: number) => void
}) {
  const { row } = props
  const [draft, setDraft] = useState(EMPTY_PO)
  const field = (key: keyof typeof EMPTY_PO, label: string, type = "text") => (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input
        type={type}
        value={draft[key]}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        {...(key === "amount" ? { inputMode: "decimal" as const, min: 0, step: "0.01" } : {})}
      />
    </label>
  )
  return (
    <div className="space-y-4 py-2">
      <label className="flex w-fit flex-col gap-1 text-xs text-muted-foreground">
        Billing timing
        <select
          className={selectClass}
          value={row.billingTiming ?? ""}
          disabled={props.busy}
          onChange={(event) => props.onTiming(event.target.value || null)}
        >
          <option value="">{BILLING_TIMING_LABEL.same_month}</option>
          {Object.entries(BILLING_TIMING_LABEL).filter(([value]) => value !== "same_month").map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {row.purchaseOrders.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>PO</TableHead>
              <TableHead>Amount (ex GST)</TableHead>
              <TableHead>Approved against it</TableHead>
              <TableHead>Publisher</TableHead>
              <TableHead>MBA</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead>
                <span className="sr-only">Archive</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {row.purchaseOrders.map((po) => (
              <TableRow key={po.id}>
                <TableCell>{po.poNumber}</TableCell>
                <TableCell className="num tabular-nums">{po.amountCents == null ? "No cap" : formatAUD(po.amountCents / 100)}</TableCell>
                <TableCell className="num tabular-nums">{formatAUD(po.usedCents / 100)}</TableCell>
                <TableCell>{po.publisher ?? "All"}</TableCell>
                <TableCell>{po.mbaNumber ?? "All"}</TableCell>
                <TableCell className="text-xs">
                  {po.startsOn ? formatDateShort(po.startsOn) : "Any start"} to{" "}
                  {po.expiresOn ? formatDateShort(po.expiresOn) : "no end"}
                  {po.expiresOn && po.expiresOn < props.today ? " (expired)" : ""}
                </TableCell>
                <TableCell className="text-xs">{po.notes ?? ""}</TableCell>
                <TableCell>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={props.busy}
                    aria-label={`Archive PO ${po.poNumber}`}
                    onClick={() => props.onArchive(po.id)}
                  >
                    Archive
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">No POs on file.</p>
      )}
      <form
        className="flex flex-wrap items-end gap-3"
        aria-label={`Add a PO for ${row.clientName}`}
        onSubmit={(event) => {
          event.preventDefault()
          void props.onAdd(draft).then((ok) => {
            if (ok) setDraft(EMPTY_PO)
          })
        }}
      >
        {field("po_number", "PO number")}
        {field("amount", "Amount, ex GST (optional)", "number")}
        {field("publisher", "Publisher (optional)")}
        {field("mba_number", "MBA (optional)")}
        {field("starts_on", "Starts", "date")}
        {field("expires_on", "Expires", "date")}
        {field("notes", "Notes")}
        <Button type="submit" size="sm" disabled={props.busy || !draft.po_number.trim()}>
          Add PO
        </Button>
      </form>
    </div>
  )
}
