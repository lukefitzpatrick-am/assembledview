"use client"

import { useCallback, useEffect, useState } from "react"
import { Download } from "lucide-react"
import { FinanceSectionsShell } from "@/components/finance/sections/FinanceSectionsShell"
import { InXeroOutcomeList } from "@/components/finance/sections/inXero/InXeroOutcomeSection"
import { SectionScopeBar } from "@/components/finance/sections/SectionScopeBar"
import { Button } from "@/components/ui/button"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { useToast } from "@/components/ui/use-toast"
import { fetchFinanceSectionsJson } from "@/lib/finance/sections/api"
import type { InXeroInvoice, InXeroPayload, InXeroRow } from "@/lib/finance/xeroCampaignMonth"
import { failureText, readApiError } from "@/lib/http/readApiError"
import { exportDraftMatchExcel } from "@/lib/finance/sections/exportDraftMatch"
import {
  useFinanceScopeApplied,
  useFinanceScopeVersion,
} from "@/lib/finance/sections/useFinanceScope"
import { BUSINESS_TZ, getMelbourneTodayISO } from "@/lib/dates/melbourne"
import type { ViewState } from "@/lib/ui/viewState"
import { cn } from "@/lib/utils"

function formatMelbourneStamp(iso: string | null, empty: string): string {
  if (!iso) return empty
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return empty
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: BUSINESS_TZ,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(d)
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ""
  const dayPeriod = pick("dayPeriod").toLowerCase()
  return `${pick("day")} ${pick("month")}, ${pick("hour")}:${pick("minute")} ${dayPeriod}`
}

export function InXeroPageClient() {
  const { toast } = useToast()
  const applied = useFinanceScopeApplied()
  const scopeVersion = useFinanceScopeVersion()
  const [view, setView] = useState<ViewState<InXeroPayload>>({ status: "loading" })
  const [updating, setUpdating] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const load = useCallback(() => {
    setView((prev) => {
      if (prev.status === "ready") return prev
      return { status: "loading" }
    })
    setUpdating(true)
    const params: Record<string, string | number | undefined | null> = {}
    if (applied.clients.length > 0) params.clients = applied.clients.join(",")
    void fetchFinanceSectionsJson<InXeroPayload>(
      "/api/finance/sections/draft-match",
      params,
      { retry: () => load() }
    ).then((next) => {
      setUpdating(false)
      setView(next)
    })
  }, [applied.clients])

  useEffect(() => {
    load()
  }, [load, scopeVersion])

  const payload = view.status === "ready" ? view.data : null
  const agreeCount = payload ? payload.rows.filter((r) => r.status === "agrees" || r.status === "resolved").length : 0
  const exceptionCount = payload ? payload.rows.length - agreeCount : 0

  const onExport = async () => {
    if (!payload) return
    setExporting(true)
    try {
      const stamp = getMelbourneTodayISO()
      await exportDraftMatchExcel(payload, `xero-check-${stamp}.xlsx`)
    } finally {
      setExporting(false)
    }
  }

  const post = async (row: InXeroRow, body: Record<string, unknown>, done: { title: string; description: string }, fallback: string) => {
    setBusyKey(row.key)
    try {
      const res = await fetch("/api/finance/sections/draft-match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error(failureText(await readApiError(res, fallback)))
      toast(done)
      load()
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Not saved",
        description: e instanceof Error ? e.message : fallback,
      })
    } finally {
      setBusyKey(null)
    }
  }

  const single = (row: InXeroRow) => ({ invoice_key: row.recordKeys[0] ?? "", xero_invoice_id: row.invoices[0]?.xeroInvoiceId ?? "" })

  const onAdopt = (row: InXeroRow) =>
    void post(row, { action: "adopt", ...single(row) }, { title: "Xero figure adopted", description: "The AV billing for this month now matches the Xero invoice." }, "The Xero figure wasn't adopted. Try again. Nothing was saved.")
  const onDispute = (row: InXeroRow) =>
    void post(row, { action: "dispute", ...single(row) }, { title: "Disputed", description: "The gap is marked disputed." }, "The dispute wasn't saved. Try again.")
  const onExplain = (row: InXeroRow, note: string) =>
    void post(row, { action: "explain", invoice_keys: row.recordKeys, note, gap_cents: row.gapCents }, { title: "Marked explained", description: "This month drops off the weekly Xero check." }, "The note wasn't saved. Try again. Nothing was changed.")
  const onAssign = (row: InXeroRow, invoice: InXeroInvoice, invoiceKey: string) =>
    void post(row, { action: "assign", invoice_key: invoiceKey, xero_invoice_id: invoice.xeroInvoiceId }, { title: "Assigned", description: `${invoice.invoiceNumber || "The invoice"} now counts toward that AV billing.` }, "The invoice wasn't assigned. Try again. Nothing was saved.")

  const showingLabel = payload
    ? `${exceptionCount} to look at · ${agreeCount} agree or explained`
    : "Xero invoices vs AV billing, by campaign and month"

  const dimmed = updating && view.status === "ready"

  return (
    <FinanceSectionsShell
      title="In Xero"
      headerNote="Every Xero invoice for a campaign in a month, added up against what AV billed. Updated each night after the Xero sync. This app never writes to Xero."
      scopeBar={<SectionScopeBar showingLabel={showingLabel} />}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-muted-foreground">
              Xero synced {formatMelbourneStamp(payload?.lastNightlySyncAt ?? null, "never")} · Last manual pull {formatMelbourneStamp(payload?.lastPulledAt ?? null, "none")}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void onExport()}
              disabled={!payload || exporting}
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              Excel
            </Button>
          </div>
        </div>

        {view.status === "loading" && !payload ? <LoadingState rows={8} /> : null}
        {view.status === "error" ? (
          <ErrorState message={view.message} onRetry={view.retry} />
        ) : null}
        {view.status === "ready" && payload && exceptionCount === 0 && agreeCount === 0 ? (
          <EmptyState
            title="Nothing to check"
            message="No Xero invoices or AV billing from September 2026 on."
          />
        ) : null}

        {payload ? (
          <div className={cn(dimmed && "opacity-70")}>
            <InXeroOutcomeList
              rows={payload.rows}
              candidates={payload.candidates}
              busyKey={busyKey}
              onAdopt={onAdopt}
              onDispute={onDispute}
              onExplain={onExplain}
              onAssign={onAssign}
            />
          </div>
        ) : null}
      </div>
    </FinanceSectionsShell>
  )
}
