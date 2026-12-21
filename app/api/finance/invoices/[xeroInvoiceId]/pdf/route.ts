import { NextRequest, NextResponse } from "next/server"

import { serveArInvoicePdf } from "@/lib/finance/invoices/invoicePdf"
import { apiErrorResponse } from "@/lib/http/apiErrorResponse.server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const revalidate = 0

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ xeroInvoiceId: string }> },
): Promise<NextResponse> {
  try {
    const { xeroInvoiceId } = await context.params
    return await serveArInvoicePdf(request, xeroInvoiceId ?? "")
  } catch (error) {
    return apiErrorResponse(request, error, { action: "Open the invoice PDF", saved: "read" })
  }
}
