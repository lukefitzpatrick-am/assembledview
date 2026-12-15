import { ChecksPageClient } from "@/components/finance/sections/reports/ChecksPageClient"
import { pageMetadata } from "@/lib/nav/routeManifest"

export const metadata = pageMetadata("/finance/reports")

export default function FinanceChecksPage() {
  return <ChecksPageClient />
}
