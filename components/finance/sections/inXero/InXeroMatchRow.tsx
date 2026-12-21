"use client"

import { useState, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { RowActionLine } from "@/components/finance/RowActionLine"
import type { RowActionMenuItem } from "@/components/finance/RowActionMenu"
import { inXeroActions } from "@/lib/finance/sections/inXeroPresentation"
import {
  monthLabel,
  signedMoney,
  type InXeroCandidate,
  type InXeroInvoice,
  type InXeroRow,
} from "@/lib/finance/xeroCampaignMonth"
import { TONE_TEXT, XERO_CHECK_STATUS } from "@/lib/design/status"
import { formatMoney } from "@/lib/format/money"
import { fromCents } from "@/lib/money"
import { cn } from "@/lib/utils"

const money = (cents: number) => formatMoney(fromCents(cents))

function gapClass(cents: number): string {
  if (cents === 0) return "text-muted-foreground"
  return cents > 0 ? TONE_TEXT.attention : TONE_TEXT.critical
}

function monthsApart(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number)
  const [by, bm] = b.split("-").map(Number)
  return Math.abs((ay! - by!) * 12 + (am! - bm!))
}

function statusWord(status: string): string {
  const s = status.trim().toLowerCase()
  return s ? s[0]!.toUpperCase() + s.slice(1) : "No status"
}

/** AV billing an unmatched invoice could belong to: same client when known, within a month either side. */
function assignOptions(row: InXeroRow, candidates: InXeroCandidate[]): InXeroCandidate[] {
  return candidates.filter(
    (c) => (row.clientId == null || c.clientId === row.clientId) && monthsApart(c.month, row.month) <= 1,
  )
}

export function InXeroMatchRow({
  row,
  candidates,
  busy,
  onAdopt,
  onDispute,
  onExplain,
  onAssign,
}: {
  row: InXeroRow
  candidates: InXeroCandidate[]
  busy: boolean
  onAdopt: () => void
  onDispute: () => void
  onExplain: (note: string) => void
  onAssign: (invoice: InXeroInvoice, invoiceKey: string) => void
}) {
  const [explainOpen, setExplainOpen] = useState(false)
  const [note, setNote] = useState("")
  const actions = inXeroActions(row)
  const options = actions.assign ? assignOptions(row, candidates) : []

  let primary: ReactNode = null
  if (actions.adopt) {
    primary = (
      <Button type="button" size="sm" disabled={busy} onClick={onAdopt}>
        Adopt Xero figure
      </Button>
    )
  } else if (actions.explain) {
    primary = (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        aria-expanded={explainOpen}
        aria-controls={`explain-${row.key}`}
        onClick={() => setExplainOpen((v) => !v)}
      >
        Mark explained
      </Button>
    )
  }

  const menuItems: RowActionMenuItem[] = row.invoices.map((inv) => ({
    label: `Open ${inv.invoiceNumber || "invoice"} in Xero`,
    disabled: !inv.xeroUrl,
    disabledReason: inv.xeroUrl ? undefined : "No Xero link: search by invoice number",
    onSelect: () => {
      if (inv.xeroUrl) window.open(inv.xeroUrl, "_blank", "noopener,noreferrer")
    },
  }))
  if (actions.dispute) menuItems.push({ label: "Dispute", disabled: busy, onSelect: onDispute })
  if (actions.adopt && actions.explain) menuItems.push({ label: "Mark explained", disabled: busy, onSelect: () => setExplainOpen(true) })

  const label = XERO_CHECK_STATUS[row.status]

  return (
    <div
      data-in-xero-row=""
      data-status={row.status}
      className="space-y-1.5 border-b border-border/50 py-3 last:border-0 last:pb-0 first:pt-0"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="num truncate text-sm font-medium text-foreground">
            {row.campaign ? `${row.campaign}, ` : ""}
            {monthLabel(row.month)}
          </p>
          <ul className="space-y-0.5">
            {row.invoices.map((inv) => (
              <li key={inv.xeroInvoiceId} className="num text-[11px] text-muted-foreground">
                {inv.invoiceNumber || "No number"} · {statusWord(inv.status)} · {money(inv.subTotalCents)}
              </li>
            ))}
          </ul>
        </div>
        <div className="shrink-0 space-y-0.5 text-right">
          <p className="num text-xs text-muted-foreground">AV {money(row.avCents)}</p>
          <p className="num text-xs text-muted-foreground">Xero {money(row.xeroCents)}</p>
          <p className={cn("num text-xs font-medium", gapClass(row.gapCents))}>Gap {signedMoney(row.gapCents)}</p>
        </div>
      </div>

      <p className="text-xs text-foreground">{row.reason}</p>
      {row.nextStep ? <p className="text-xs text-muted-foreground">{row.nextStep}</p> : null}

      <RowActionLine
        pill={
          <Badge variant={label.tone} size="sm">
            {label.label}
          </Badge>
        }
        primary={primary}
        menuItems={menuItems}
      />

      {explainOpen ? (
        <div id={`explain-${row.key}`} className="flex flex-col gap-1.5 pt-1" data-in-xero-explain="">
          <Textarea
            autoFocus
            aria-label="Why the gap is fine"
            placeholder="Why the gap is fine, for example: billed with the next month on INV-1519."
            value={note}
            maxLength={500}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
            className="text-xs"
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy || !note.trim()}
              disabledReason={!busy && !note.trim() ? "Write a short note first" : undefined}
              onClick={() => onExplain(note.trim())}
            >
              Save note
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setExplainOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {actions.assign
        ? row.invoices.map((inv) => (
            <div key={inv.xeroInvoiceId} className="flex flex-col gap-1 pt-1" data-in-xero-assign="">
              <Select disabled={busy || options.length === 0} onValueChange={(key) => onAssign(inv, key)}>
                <SelectTrigger className="h-8 w-full max-w-[18rem] text-xs" aria-label={`Assign ${inv.invoiceNumber || "invoice"} to AV billing`}>
                  <SelectValue
                    placeholder={options.length === 0 ? "No AV billing nearby to assign" : `Assign ${inv.invoiceNumber || "invoice"} to AV billing`}
                  />
                </SelectTrigger>
                <SelectContent>
                  {options.map((c) => (
                    <SelectItem key={c.invoiceKey} value={c.invoiceKey}>
                      {`${c.campaign || "No MBA"} · ${monthLabel(c.month)} · ${money(c.avCents)}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))
        : null}
    </div>
  )
}
