import { getClientHubSummariesForAdminHub } from '@/lib/api/dashboard'
import { loadWebReportStatusesBySlug } from '@/lib/webReport/admin/statusLoad'
import { ClientHubPageClient } from './ClientHubPageClient'
import { setupStatusesByClientId } from '@/lib/clientOnboarding/store.server'

export const dynamic = 'force-dynamic'

export default async function ClientHubPage() {
  const [summaries, webStatuses, setups] = await Promise.all([
    getClientHubSummariesForAdminHub(),
    loadWebReportStatusesBySlug(),
    // CC1: a failed read hides the Setting up chips, never the hub.
    setupStatusesByClientId().catch((err) => {
      console.error('[client-hub] set-up statuses read failed', err)
      return null
    }),
  ])
  const settingUpIds = Object.entries(setups ?? {})
    .filter(([, status]) => status === 'setting_up')
    .map(([id]) => Number(id))
  return (
    <ClientHubPageClient
      summaries={summaries}
      webStatuses={webStatuses.ok ? webStatuses.bySlug : null}
      settingUpIds={settingUpIds}
    />
  )
}
