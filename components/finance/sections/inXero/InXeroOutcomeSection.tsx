"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { InXeroMatchRow } from "@/components/finance/sections/inXero/InXeroMatchRow"
import {
  IN_XERO_CLIENT_GRID_CLASS,
  IN_XERO_SECTIONS,
  groupInXeroRowsByClient,
  rowsInSection,
  type InXeroSection,
} from "@/lib/finance/sections/inXeroPresentation"
import type { InXeroCandidate, InXeroInvoice, InXeroRow } from "@/lib/finance/xeroCampaignMonth"

type RowHandlers = {
  candidates: InXeroCandidate[]
  busyKey: string | null
  onAdopt: (row: InXeroRow) => void
  onDispute: (row: InXeroRow) => void
  onExplain: (row: InXeroRow, note: string) => void
  onAssign: (row: InXeroRow, invoice: InXeroInvoice, invoiceKey: string) => void
}

export function InXeroOutcomeList({ rows, ...handlers }: { rows: InXeroRow[] } & RowHandlers) {
  return (
    <div data-in-xero-outcomes="" className="space-y-6">
      {IN_XERO_SECTIONS.map((section) => {
        const sectionRows = rowsInSection(rows, section)
        if (sectionRows.length === 0) return null
        return <InXeroOutcomeSection key={section.id} section={section} rows={sectionRows} {...handlers} />
      })}
    </div>
  )
}

function InXeroOutcomeSection({ section, rows, candidates, busyKey, onAdopt, onDispute, onExplain, onAssign }: { section: InXeroSection; rows: InXeroRow[] } & RowHandlers) {
  const [open, setOpen] = useState(!section.collapsed)
  const cards = groupInXeroRowsByClient(rows)

  const heading = (
    <h2 className="text-sm font-semibold text-foreground">
      {section.title}
      <span className="num ml-2 font-normal text-muted-foreground">{rows.length}</span>
    </h2>
  )

  const grid = (
    <div data-in-xero-client-grid="" className={IN_XERO_CLIENT_GRID_CLASS}>
      {cards.map((card) => (
        <article key={card.clientKey} data-in-xero-client-card="" className="rounded-card border border-border bg-card shadow-e1">
          <header className="flex items-start justify-between gap-3 border-b border-border bg-surface-panel px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{card.clientName}</p>
              <p className="num text-xs text-muted-foreground">
                {card.rows.length} {card.rows.length === 1 ? "campaign month" : "campaign months"}
              </p>
            </div>
          </header>
          <div className="px-4 py-2">
            {card.rows.map((row) => (
              <InXeroMatchRow
                key={row.key}
                row={row}
                candidates={candidates}
                busy={busyKey === row.key}
                onAdopt={() => onAdopt(row)}
                onDispute={() => onDispute(row)}
                onExplain={(note) => onExplain(row, note)}
                onAssign={(invoice, key) => onAssign(row, invoice, key)}
              />
            ))}
          </div>
        </article>
      ))}
    </div>
  )

  if (!section.collapsed) {
    return (
      <section data-outcome-section={section.id} data-collapsed="false" className="space-y-2">
        {heading}
        {grid}
      </section>
    )
  }

  return (
    <section data-outcome-section={section.id} data-collapsed={open ? "false" : "true"}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center justify-between">
          {heading}
          <CollapsibleTrigger asChild>
            <Button type="button" size="sm" variant="ghost">
              {open ? "Hide" : "Show"}
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="mt-2">{grid}</CollapsibleContent>
      </Collapsible>
    </section>
  )
}
