"use client"

/**
 * Invoicing section page — adapted COPY of hub `ReceivablesPageClient`.
 * Wired to `useFinanceScope` + auto-load (no Load gate). Legacy files untouched.
 */

import { useCallback, useEffect, useMemo, useState } from "react"
import { saveAs } from "file-saver"
import { Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { BulkApproveReadyButton } from "@/components/finance/sections/invoicing/BulkApproveReadyButton"
import { ClearForIssueButton } from "@/components/finance/sections/invoicing/ClearForIssueButton"
import { SendToAccountsButton } from "@/components/finance/sections/invoicing/SendToAccountsButton"
import { BillingMonthChips } from "@/components/finance/sections/invoicing/BillingMonthChips"
import { BillingStatCards } from "@/components/finance/sections/invoicing/BillingStatCards"
import { InvoicingClientCard } from "@/components/finance/sections/invoicing/InvoicingClientCard"
import { InvoicingRecordsTable, type InvoicingTableRow } from "@/components/finance/sections/invoicing/InvoicingRecordsTable"
import { InvoicingToolbar } from "@/components/finance/sections/invoicing/InvoicingToolbar"
import { FinanceSectionsShell } from "@/components/finance/sections/FinanceSectionsShell"
import { ListGridToggle } from "@/components/ui/list-grid-toggle"
import { billingMonthAccent } from "@/components/layout/pageTitleCopy"
import { EmptyState } from "@/components/finance/sections/EmptyState"
import { ErrorState } from "@/components/finance/sections/ErrorState"
import { LoadingState } from "@/components/finance/sections/LoadingState"
import { grainFromBillingRecord } from "@/lib/finance/billingApproveGrain"
import { approveBillingRecords } from "@/lib/finance/api"
import { formatAUD } from "@/lib/format/money"
import { formatDateShort } from "@/lib/format/date"
import { summariseBillingStatCards } from "@/lib/finance/sections/billingPresentation"
import { summariseLastExport } from "@/lib/finance/approvedReceivablesExport"
import {
  downloadInvoicingReviewCsv,
  downloadInvoicingReviewWorkbook,
  markHeldAbovePlan,
} from "@/lib/finance/invoicingReviewDownload"
import {
  INVOICING_CLIENT_GRID_CLASS,
  type InvoicingClientBlockerMeta,
} from "@/lib/finance/sections/invoicingRowPresentation"
import { loadInvoicingClientBlockerMeta } from "@/lib/finance/sections/invoicingClientBlockerMeta"
import { loadFinanceOwnerCardInfo, type FinanceOwnerCardInfo } from "@/lib/finance/financeOwners"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import type { BillingRecord } from "@/lib/types/financeBilling"
import type { MonthGroup } from "@/lib/finance/useReceivablesData"
import {
  DEFAULT_INVOICING_LOCAL_FILTERS,
  useInvoicingReceivablesData,
  type InvoicingLocalFilters,
} from "@/lib/finance/sections/useInvoicingReceivablesData"
import { useFinanceScopeApplied } from "@/lib/finance/sections/useFinanceScope"
import { useToast } from "@/components/ui/use-toast"
import { cn } from "@/lib/utils"

function collectBillingRecordsFromMonthGroups(groups: MonthGroup[]): BillingRecord[] {
  const out: BillingRecord[] = []
  for (const mg of groups) {
    for (const c of mg.clients) {
      for (const mp of [...c.mediaPlans, ...c.scopeOfWorks]) out.push(...mp.records)
      out.push(...c.retainers)
    }
  }
  return out
}

function collectBillingRecordsFromMonthGroup(mg: MonthGroup): BillingRecord[] {
  return collectBillingRecordsFromMonthGroups([mg])
}

function monthReadyStats(mg: MonthGroup): { count: number; amountDollars: number } {
  let count = 0
  let amountDollars = 0
  for (const record of collectBillingRecordsFromMonthGroup(mg)) {
    if ((record.state ?? "ready") !== "ready") continue
    count += 1
    amountDollars += record.total
  }
  return { count, amountDollars }
}

function monthTableRows(mg: MonthGroup): InvoicingTableRow[] {
  const rows: InvoicingTableRow[] = []
  for (const client of mg.clients) {
    for (const mp of client.mediaPlans) {
      for (const record of mp.records) rows.push({ record, kind: "media", mp })
    }
    for (const mp of client.scopeOfWorks) {
      for (const record of mp.records) rows.push({ record, kind: "sow", mp })
    }
    for (const record of client.retainers) {
      rows.push({ record, kind: "retainer", mp: null })
    }
  }
  return rows
}

function InvoicingMonthSections({
  groups,
  layout,
  refetch,
  onNotesSaved,
  onLineAmountCommitted,
  clientMetaById,
  ownerInfo,
  approveBusy,
  fy,
  onApproveReady,
  onSent,
  onCleared,
}: {
  groups: MonthGroup[]
  layout: "cards" | "table"
  refetch: () => void
  onNotesSaved?: (result: {
    invoice_key: string
    notes: string
    persisted_record_id: number
  }) => void
  onLineAmountCommitted?: (
    line: import("@/lib/types/financeBilling").BillingLineItem,
    next: { amount: number; billing_mode?: "auto" | "manual" | null },
    ctx: import("@/lib/finance/commitInlineScheduleAmountEdit").InlineScheduleEditContext
  ) => void
  clientMetaById: Map<number, InvoicingClientBlockerMeta>
  /** FP-6 finance owner and FIN4 PO flag per client. Empty until migrations 0105 / 0183 are applied. */
  ownerInfo: FinanceOwnerCardInfo
  approveBusy?: boolean
  fy: number
  onApproveReady?: (monthIso: string) => void
  onSent: () => void
  onCleared: () => void
}) {
  if (groups.length === 0) return null
  return (
    <div className="space-y-8">
      {groups.map((mg) => {
        const invoiceCount = collectBillingRecordsFromMonthGroup(mg).length
        const ready = onApproveReady ? monthReadyStats(mg) : null
        return (
        <section key={mg.monthIso} className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-border/50 pb-2">
            <p className="text-sm font-medium text-foreground">
              {mg.monthLabel}
              <span className="num"> · {formatAUD(mg.total)}</span>
              <span className="font-normal text-muted-foreground">
                {" "}
                · {invoiceCount} {invoiceCount === 1 ? "invoice" : "invoices"}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <SendToAccountsButton
                fy={fy}
                month={mg.monthIso}
                monthLabel={mg.monthLabel}
                disabled={approveBusy}
                onSent={onSent}
              />
              <ClearForIssueButton
                month={mg.monthIso}
                monthLabel={mg.monthLabel}
                disabled={approveBusy}
                onSent={onCleared}
              />
              {ready ? (
                <BulkApproveReadyButton
                  count={ready.count}
                  amountDollars={ready.amountDollars}
                  monthLabel={mg.monthLabel}
                  busy={approveBusy}
                  onConfirm={() => onApproveReady?.(mg.monthIso)}
                />
              ) : null}
            </div>
          </div>
          {layout === "table" ? (
            <InvoicingRecordsTable
              rows={monthTableRows(mg)}
              refetch={refetch}
              onNotesSaved={onNotesSaved}
              onLineAmountCommitted={onLineAmountCommitted}
              clientMetaById={clientMetaById}
            />
          ) : (
            <div data-invoicing-client-grid="" className={INVOICING_CLIENT_GRID_CLASS}>
              {mg.clients.map((client) => (
                <InvoicingClientCard
                  key={`${mg.monthIso}-${client.clientsId}`}
                  client={client}
                  monthLabel={mg.monthLabel}
                  refetch={refetch}
                  onNotesSaved={onNotesSaved}
                  onLineAmountCommitted={onLineAmountCommitted}
                  clientMeta={clientMetaById.get(client.clientsId) ?? null}
                  financeOwnerName={ownerInfo.names.get(client.clientsId) ?? null}
                  poFlag={ownerInfo.poFlags.get(client.clientsId) ?? null}
                />
              ))}
            </div>
          )}
        </section>
        )
      })}
    </div>
  )
}

export function InvoicingPageClient() {
  const applied = useFinanceScopeApplied()
  const [localFilters, setLocalFilters] = useState<InvoicingLocalFilters>(
    () => DEFAULT_INVOICING_LOCAL_FILTERS
  )
  const [layout, setLayout] = useState<"cards" | "table">("cards")
  const {
    loading,
    isUpdating,
    visibleMonthGroups,
    loadError,
    bumpFetch,
    updateNotesByInvoiceKey,
    updateReceivableLineAmount,
  } = useInvoicingReceivablesData(localFilters)

  const { toast } = useToast()
  const [approveBusy, setApproveBusy] = useState(false)
  const [clientMetaById, setClientMetaById] = useState<Map<number, InvoicingClientBlockerMeta>>(
    () => new Map()
  )

  useEffect(() => {
    let cancelled = false
    void loadInvoicingClientBlockerMeta().then((map) => {
      if (!cancelled) setClientMetaById(map)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const [ownerInfo, setOwnerInfo] = useState<FinanceOwnerCardInfo>(() => ({
    names: new Map(),
    poFlags: new Map(),
  }))
  useEffect(() => {
    let cancelled = false
    void loadFinanceOwnerCardInfo(getMelbourneTodayISO()).then((info) => {
      if (!cancelled) setOwnerInfo(info)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const handleNotesSaved = useCallback(
    (result: { invoice_key: string; notes: string; persisted_record_id: number }) => {
      updateNotesByInvoiceKey(result.invoice_key, {
        notes: result.notes || null,
        persisted_record_id: result.persisted_record_id,
      })
    },
    [updateNotesByInvoiceKey]
  )

  const handleLineAmountCommitted = useCallback(
    (
      line: import("@/lib/types/financeBilling").BillingLineItem,
      next: { amount: number; billing_mode?: "auto" | "manual" | null },
      ctx: import("@/lib/finance/commitInlineScheduleAmountEdit").InlineScheduleEditContext
    ) => {
      updateReceivableLineAmount(
        {
          mba_number: ctx.mbaNumber,
          billing_month: ctx.billingMonthIso,
          schedule_line_item_id: line.schedule_line_item_id,
          item_code: line.item_code,
          line_type: line.line_type,
        },
        next
      )
    },
    [updateReceivableLineAmount]
  )

  const allRecords = useMemo(
    () => collectBillingRecordsFromMonthGroups(visibleMonthGroups),
    [visibleMonthGroups]
  )
  const readyGrains = useMemo(
    () =>
      allRecords.flatMap((r) => {
        if ((r.state ?? "ready") !== "ready") return []
        const grain = grainFromBillingRecord(r)
        return grain ? [grain] : []
      }),
    [allRecords]
  )
  const lastExport = useMemo(() => summariseLastExport(allRecords), [allRecords])
  const lastExportLine = useMemo(() => {
    if (!lastExport) return null
    const name = lastExport.exportedByName ?? "finance admin"
    const clients =
      lastExport.clientCount === 1 ? "1 client" : `${lastExport.clientCount} clients`
    return `Last sent ${formatDateShort(lastExport.exportedAt)} by ${name} · ${clients} · ${formatAUD(lastExport.total)}`
  }, [lastExport])

  const statCards = useMemo(() => summariseBillingStatCards(allRecords), [allRecords])

  // Review downloads: the rows shown (scope + local filters), same builder as
  // the accounts pack. Read-only: no exported_at, no status change, no writes.
  const [downloadBusy, setDownloadBusy] = useState(false)
  const downloadRange = applied.monthRange
  const downloadExcel = useCallback(async () => {
    if (downloadBusy || allRecords.length === 0) return
    setDownloadBusy(true)
    try {
      const { missingLegalBusinessNames } = await downloadInvoicingReviewWorkbook(
        await markHeldAbovePlan(allRecords),
        downloadRange,
        { save: saveAs }
      )
      if (missingLegalBusinessNames.length > 0) {
        const names = missingLegalBusinessNames.map((c) => c.displayName).join(", ")
        console.warn(
          "[FIN-6] Clients missing legalbusinessname (Excel used display name):",
          missingLegalBusinessNames
        )
        toast({
          title: "Workbook downloaded",
          description: `${missingLegalBusinessNames.length} client(s) missing legal business name (used display name): ${names}.`,
        })
      } else {
        toast({ title: "Workbook downloaded" })
      }
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Could not download the workbook",
        description: e instanceof Error ? e.message : "Something went wrong. Try again.",
      })
    } finally {
      setDownloadBusy(false)
    }
  }, [downloadBusy, allRecords, downloadRange, toast])

  const downloadCsv = useCallback(async () => {
    if (downloadBusy || allRecords.length === 0) return
    setDownloadBusy(true)
    try {
      downloadInvoicingReviewCsv(await markHeldAbovePlan(allRecords), downloadRange, { save: saveAs })
      toast({ title: "CSV downloaded" })
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Could not download the CSV",
        description: e instanceof Error ? e.message : "Something went wrong. Try again.",
      })
    } finally {
      setDownloadBusy(false)
    }
  }, [downloadBusy, allRecords, downloadRange, toast])

  const downloadDisabled = downloadBusy || loading || isUpdating || allRecords.length === 0

  const approveReadyForMonth = useCallback(
    async (billing_month: string) => {
      const grains = readyGrains.filter((g) => g.billing_month === billing_month)
      if (grains.length === 0 || approveBusy) return
      setApproveBusy(true)
      try {
        const res = await approveBillingRecords({
          invoice_keys: grains.map((g) => g.invoice_key),
          billing_month,
        })
        const notFoundKeys = (res.errors ?? [])
          .filter((err) => err.error === "not_found")
          .map((err) => err.invoice_key)
        const heldCount = (res.errors ?? []).filter((err) => err.error === "client_details_missing").length
        const notes = [
          notFoundKeys.length > 0 ? `${notFoundKeys.length} could not be derived on the server.` : "",
          heldCount > 0
            ? `${heldCount} not approved: the client has no legal name or ABN yet.`
            : "",
        ].filter(Boolean)
        toast({
          title: `Approved ${res.records.length} invoice${res.records.length === 1 ? "" : "s"}`,
          description: notes.length ? notes.join(" ") : undefined,
        })
        bumpFetch()
      } catch (e) {
        toast({
          variant: "destructive",
          title: "Could not approve",
          description: e instanceof Error ? e.message : "Something went wrong. Try again.",
        })
      } finally {
        setApproveBusy(false)
      }
    },
    [readyGrains, approveBusy, toast, bumpFetch]
  )

  const coldLoading = loading && visibleMonthGroups.length === 0 && !loadError
  const showNoReceivables =
    !loading && !isUpdating && !loadError && visibleMonthGroups.length === 0

  return (
    <FinanceSectionsShell
      title="To bill,"
      accent={billingMonthAccent(applied.monthRange.from, applied.monthRange.to) || undefined}
      headerNote="Expected billing from AssembledView matched against Xero. All figures ex GST."
      scopeBarFramed={false}
      scopeBar={
        <div className="space-y-3">
          <BillingMonthChips />
          <InvoicingToolbar
            showingLabel={`Receivables · ${applied.monthRange.from} → ${applied.monthRange.to}`}
            lastExportLine={lastExportLine}
            downloadActions={
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={downloadDisabled}
                  onClick={() => void downloadExcel()}
                  data-testid="invoicing-download-excel"
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  {downloadBusy ? "Building…" : "Download Excel"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={downloadDisabled}
                  onClick={downloadCsv}
                  data-testid="invoicing-download-csv"
                >
                  Download CSV
                </Button>
              </>
            }
            localFilters={localFilters}
            onLocalFiltersChange={setLocalFilters}
          />
        </div>
      }
    >
      <div className="space-y-4">
        {isUpdating ? (
          <div
            className="flex items-center gap-2 rounded-input border border-border bg-surface-panel px-3 py-1.5"
            aria-live="polite"
          >
            <div className="h-1.5 flex-1 overflow-hidden rounded-pill bg-[var(--fill-track)]">
              <div className="h-full w-1/3 animate-pulse rounded-pill bg-primary" />
            </div>
            <span className="text-xs font-medium text-muted-foreground">Updating…</span>
          </div>
        ) : null}

        {coldLoading || loadError || showNoReceivables || visibleMonthGroups.length > 0 ? (
          <BillingStatCards
            view={
              coldLoading
                ? "loading"
                : loadError
                  ? "error"
                  : showNoReceivables
                    ? "empty"
                    : "ready"
            }
            errorMessage={loadError ?? undefined}
            cards={statCards}
            clientIds={applied.clients}
          />
        ) : null}

        {coldLoading ? <LoadingState rows={5} /> : null}

        {loadError && !coldLoading ? (
          <ErrorState title="Could not load receivables" message={loadError} onRetry={bumpFetch} />
        ) : null}

        {showNoReceivables ? (
          <EmptyState
            title="No receivables"
            message="No receivables for the current scope and filters."
          />
        ) : null}

        {!coldLoading && visibleMonthGroups.length > 0 ? (
          <div
            className={cn(isUpdating && "pointer-events-none opacity-60")}
            aria-busy={isUpdating || undefined}
          >
            <div className="relative mt-4 space-y-6 pt-1">
              <div className="flex justify-end">
                <ListGridToggle
                  label="Layout"
                  value={layout === "cards" ? "grid" : "list"}
                  onChange={(next) => setLayout(next === "grid" ? "cards" : "table")}
                />
              </div>
              <InvoicingMonthSections
                groups={visibleMonthGroups}
                layout={layout}
                refetch={bumpFetch}
                onNotesSaved={handleNotesSaved}
                onLineAmountCommitted={handleLineAmountCommitted}
                clientMetaById={clientMetaById}
                ownerInfo={ownerInfo}
                approveBusy={approveBusy || isUpdating}
                fy={applied.fy}
                onSent={() => {
                  toast({ title: "Sent to accounts" })
                  bumpFetch()
                }}
                onCleared={() => {
                  toast({ title: "Clearance sent" })
                  bumpFetch()
                }}
                onApproveReady={(monthIso) => void approveReadyForMonth(monthIso)}
              />
            </div>
          </div>
        ) : null}

        <p className="text-[11px] text-muted-foreground">
          Source: schedules (legacy read) — rows read arrives with M8
        </p>
      </div>
    </FinanceSectionsShell>
  )
}
