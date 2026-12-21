import { NextRequest, NextResponse } from "next/server"
import { formatInvoiceDate, financeClientNamesMatch, type FinanceLineItem } from "@/lib/finance/utils"
import {
  extractLineItemsFromScopeCost,
  extractLineItemsFromScopeSchedule,
  parseScopeJSON,
} from "@/lib/finance/scopeScheduleExtract"
import { requireFinanceAdmin } from "@/lib/requireRole"
import { readScopeOfWork } from "@/lib/data/readFinance"
import { scopeMonthBilling } from "@/lib/scopes/scopeStage"
import { scopeInvoiceName } from "@/lib/scopes/scopeTemplates"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const maxDuration = 60

type ScopeOfWork = {
  id: number
  scope_id?: string
  client_name?: string
  project_name?: string
  project_status?: string
  /** Pack 3 type: invoice rows read "SEO: <project>, <Month YYYY>". */
  scope_type?: string | null
  bill_shape?: string | null
  closed_on?: string | null
  scope_date?: string
  payment_terms_and_conditions?: string
  billing_schedule?: unknown
  billingSchedule?: unknown
  cost?: unknown
}

type FinanceServiceRow = {
  itemCode: string
  service: string
  amount: number
}

type FinanceCampaignData = {
  clientName: string
  mbaNumber: string
  poNumber?: string
  campaignName: string
  paymentDays: number
  paymentTerms: string
  invoiceDate: string
  lineItems: FinanceLineItem[]
  serviceRows: FinanceServiceRow[]
  total: number
}

/**
 * GET /api/finance/sow — already dual via readScopeOfWork (X3 cleanup: no Xano imports).
 */
export async function GET(request: NextRequest) {
  const gate = await requireFinanceAdmin(request)
  if ("response" in gate) return gate.response

  try {
    const searchParams = request.nextUrl.searchParams
    const monthParam = searchParams.get("month") // YYYY-MM
    const clientFilterRaw = searchParams.get("client")
    const clientFilter = clientFilterRaw ? decodeURIComponent(clientFilterRaw.trim()) : ""

    if (!monthParam) {
      return NextResponse.json({ error: "Month parameter is required (format: YYYY-MM)" }, { status: 400 })
    }

    const [year, month] = monthParam.split("-").map(Number)
    if (!year || !month || month < 1 || month > 12) {
      return NextResponse.json({ error: "Invalid month format. Use YYYY-MM" }, { status: 400 })
    }

    const scopes = (await readScopeOfWork()) as unknown as ScopeOfWork[]
    const bookedApproved: FinanceCampaignData[] = []
    const other: FinanceCampaignData[] = []

    scopes.forEach((scope) => {
      const scopeClientName = scope.client_name || ""
      if (clientFilter && !financeClientNamesMatch(scopeClientName, clientFilter)) {
        return
      }

      const billingSchedule = parseScopeJSON(scope.billingSchedule ?? scope.billing_schedule)
      const lineItemsFromSchedule = extractLineItemsFromScopeSchedule(billingSchedule, year, month, {
        projectName: scopeInvoiceName(scope),
      })
      const fallbackLineItems = extractLineItemsFromScopeCost(scope.cost)
      const lineItems = lineItemsFromSchedule.length > 0 ? lineItemsFromSchedule : fallbackLineItems

      const total = lineItems.reduce((sum, item) => sum + item.amount, 0)
      if (total <= 0) return

      const paymentTerms = scope.payment_terms_and_conditions || "Net 30 days"
      const campaignData: FinanceCampaignData = {
        clientName: scope.client_name || "Unknown Client",
        mbaNumber: scope.scope_id || scope.id?.toString() || "SOW",
        poNumber: "",
        campaignName: scope.project_name || "Scope of Work",
        paymentDays: 30,
        paymentTerms,
        invoiceDate: formatInvoiceDate(year, month),
        lineItems,
        serviceRows: [],
        total,
      }

      const billing = scopeMonthBilling(scope, year, month)
      if (billing === "booked") bookedApproved.push(campaignData)
      else if (billing === "draft") other.push(campaignData)
    })

    return NextResponse.json({
      bookedApproved,
      other,
      meta: {
        selectedMonth: monthParam,
        clientFilter: clientFilter || undefined,
        totalScopes: scopes.length,
        bookedApprovedCount: bookedApproved.length,
        otherCount: other.length,
      },
    })
  } catch (error: unknown) {
    console.error("Error fetching finance SOW data:", error)
    const details = error instanceof Error ? error.message : String(error)
    return apiErrorResponse(request, error, { action: "Load finance SOW data", saved: "read" })
  }
}
