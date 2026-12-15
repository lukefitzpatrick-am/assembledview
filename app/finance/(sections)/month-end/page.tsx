import { Suspense } from "react"
import { notFound } from "next/navigation"

import { LoadingState } from "@/components/finance/sections/LoadingState"
import { MonthEndPageClient } from "@/components/finance/sections/monthEnd/MonthEndPageClient"
import { isFeatureOn } from "@/lib/features/server"
import { pageMetadata } from "@/lib/nav/routeManifest"

export const metadata = pageMetadata("/finance/month-end")
export const dynamic = "force-dynamic"

export default async function MonthEndPage() {
  if (!(await isFeatureOn("finance_month_end"))) notFound()
  return (
    <Suspense fallback={<LoadingState rows={8} className="m-4" />}>
      <MonthEndPageClient />
    </Suspense>
  )
}
