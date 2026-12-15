import { getClientHubSummariesForAdminHub } from '@/lib/api/dashboard'
import { loadWebReportStatusesBySlug } from '@/lib/webReport/admin/statusLoad'
import { ClientHubPageClient } from './ClientHubPageClient'
import { setupStatusesByClientId } from '@/lib/clientOnboarding/store.server'
import { auth0 } from '@/lib/auth0'
import { hasRole } from '@/lib/rbac'
import { getMelbourneTodayISO } from '@/lib/dates/melbourne'
import { loadOverdueDigestSources } from '@/lib/finance/overdueDigest'
import { listActiveLinks } from '@/lib/m365/links/store.server'
import { listMyClientIds } from '@/lib/pacing/myCampaigns.server'

export const dynamic = 'force-dynamic'

/** A failed side read hides its counter (null), never the list. */
function soft<T>(label: string, p: Promise<T>): Promise<T | null> {
  return p.catch((err) => {
    console.error(`[client-hub] ${label} read failed`, err)
    return null
  })
}

/** Overdue invoices per client id, counts only (Q642). */
async function overdueCounts(today: string): Promise<Record<number, number>> {
  const out: Record<number, number> = {}
  for (const row of await loadOverdueDigestSources(today)) {
    if (row.clientId != null) out[row.clientId] = (out[row.clientId] ?? 0) + 1
  }
  return out
}

export default async function ClientHubPage() {
  const session = await auth0.getSession()
  const isAdmin = Boolean(session?.user && hasRole(session.user, ['admin']))
  const email = typeof session?.user?.email === 'string' ? session.user.email : ''
  const today = getMelbourneTodayISO()
  const [summaries, webStatuses, setups, overdue, links, myClientIds] = await Promise.all([
    getClientHubSummariesForAdminHub(),
    loadWebReportStatusesBySlug(),
    // CC1: a failed read hides the Setting up chips, never the hub.
    soft('set-up statuses', setupStatusesByClientId()),
    isAdmin ? soft('overdue invoices', overdueCounts(today)) : null,
    isAdmin ? soft('Teams links', listActiveLinks()) : null,
    email ? soft('followed clients', listMyClientIds(email)) : null,
  ])
  const settingUpIds = Object.entries(setups ?? {})
    .filter(([, status]) => status === 'setting_up')
    .map(([id]) => Number(id))
  const teamCodes = links
    ? links.filter((l) => l.recordType === 'client' && l.clientCode).map((l) => String(l.clientCode).toLowerCase())
    : null
  return (
    <ClientHubPageClient
      summaries={summaries}
      webStatuses={webStatuses.ok ? webStatuses.bySlug : null}
      settingUpIds={settingUpIds}
      overdueByClientId={overdue}
      teamClientCodes={teamCodes}
      followingIds={myClientIds}
      today={today}
    />
  )
}
