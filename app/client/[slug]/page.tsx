import { notFound, redirect } from 'next/navigation'
import { getClientDashboardData } from '@/lib/api/dashboard'
import { currentAuFyRange, rangeFromDashboardSearchParams } from '@/lib/dashboard/clientDateRange'
import { auth0 } from '@/lib/auth0'
import { fetchClientById } from '@/lib/clients/fetchClientById'
import { fetchXanoClientRowByUrlSlug } from '@/lib/clients/fetchClientRowByUrlSlug'
import { hasRole } from '@/lib/rbac'
import { ClientDashboardPageContent } from '@/components/dashboard/ClientDashboardPageContent'
import { loadWebReportStatusForClientId } from '@/lib/webReport/admin/statusLoad'
import { ViewAsStartButton } from '@/components/view-as/ViewAsDialog'
import { loadClientIdentity } from '@/lib/clients/identity.server'
import { ClientGeneralCheck } from '@/components/m365/ClientGeneralCheck'
import { ClientTeamPicker } from '@/components/m365/ClientTeamPicker'
import { HeaderFacts } from '@/components/layout/HeaderFacts'
import { WebSearchStatusChip } from '@/components/dashboard/WebSearchHubLink'
import { webReportViewerHref } from '@/lib/webReport/admin/status'
import { linksForClient } from '@/lib/m365/links/store.server'
import { isFeatureOn } from '@/lib/features/server'
import Link from 'next/link'
import { parseHubTab } from '@/lib/clients/hubTabs'
import { codexOpenHref } from '@/lib/codex/composeLink'
import { resolveMetaPageIdForClient } from '@/lib/clients/metaPageIdServer'
import { readOnboarding, setupStatusesByClientId } from '@/lib/clientOnboarding/store.server'
import { StatusPill } from '@/components/ui/status-pill'
import { ClientArchiveButton } from '@/components/client-hub/ClientArchiveButton'
import { teamArchiveDueOn } from '@/lib/clients/teamArchive'

export const dynamic = 'force-dynamic'

const factLink = 'text-sm font-medium underline underline-offset-4'

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams?: Promise<{
    fy?: string | string[]
    startDate?: string | string[]
    endDate?: string | string[]
    tab?: string | string[]
  }>
}

export default async function ClientHubDetailPage({ params, searchParams }: PageProps) {
  const { slug } = await params
  if (!slug?.trim()) {
    notFound()
  }

  const sp = searchParams ? await searchParams : undefined
  const range = rangeFromDashboardSearchParams(sp)
  const defaultRange = currentAuFyRange()

  const session = await auth0.getSession()
  const user = session?.user
  if (!user) {
    redirect(`/auth/login?returnTo=/client/${encodeURIComponent(slug)}`)
  }
  // Match AdminGuard: full client row (incl. brain) only for admins — never for tenant clients.
  if (!hasRole(user, ['admin'])) {
    redirect('/dashboard')
  }

  const [clientData, slugRow] = await Promise.all([
    getClientDashboardData(slug, { rangeStartISO: range.rangeStartISO, rangeEndISO: range.rangeEndISO, campaignScope: "group" }),
    fetchXanoClientRowByUrlSlug(slug),
  ])

  const clientRecord =
    slugRow?.id != null
      ? (await fetchClientById(slugRow.id as string | number)) ?? slugRow
      : slugRow

  if (!clientData) {
    notFound()
  }

  const slugClientId = Number(slugRow?.id)
  const hasClientId = Number.isFinite(slugClientId) && slugClientId > 0
  const clientCode =
    typeof clientRecord?.mbaidentifier === 'string' ? clientRecord.mbaidentifier.trim().toLowerCase() : ''
  const [webStatus, identity, m365, wipOn, metaPageId, setupStatuses] = await Promise.all([
    hasClientId ? loadWebReportStatusForClientId(slugClientId) : null,
    // UX1 item 8: a failed read hides the Identity section, never the hub.
    hasClientId
      ? loadClientIdentity(slugClientId, slug).catch((err) => {
          console.error('[client-hub] identity read failed', err)
          return null
        })
      : null,
    // Microsoft 365 links (phase 0): a failed read hides the buttons, never the hub.
    clientCode
      ? linksForClient(clientCode).catch((err) => {
          console.error('[client-hub] m365 links read failed', err)
          return null
        })
      : null,
    // Q322: the client WIP view link.
    isFeatureOn('client_wip_view'),
    // Creative tab (Q370): same Meta page id as /dashboard/[slug]/creative. A failed read leaves it blank.
    resolveMetaPageIdForClient(hasClientId ? slugClientId : null, slugRow?.idmeta).catch(() => ''),
    // Q640: set-up status orders the tabs. A failed read shows the usual tabs.
    hasClientId
      ? setupStatusesByClientId().catch((err) => {
          console.error('[client-hub] set-up status read failed', err)
          return null
        })
      : null,
  ])
  const setupStatus = (hasClientId && setupStatuses?.[slugClientId]) || null
  // Header progress while setting up (Q640). A failed read shows the pill alone.
  const onboarding =
    setupStatus === 'setting_up'
      ? await readOnboarding(slugClientId).catch((err) => {
          console.error('[client-hub] onboarding read failed', err)
          return null
        })
      : null
  const progress = onboarding?.view
  const m365Client = m365?.find((l) => l.recordType === 'client') ?? null
  const archivedAt = typeof clientRecord?.archived_at === 'string' ? clientRecord.archived_at : null

  const clientLogo =
    typeof clientRecord?.logo === 'string' && clientRecord.logo.trim()
      ? clientRecord.logo
      : typeof clientRecord?.client_logo === 'string' && clientRecord.client_logo.trim()
        ? clientRecord.client_logo
        : undefined

  return (
    <ClientDashboardPageContent
      slug={slug}
      clientData={{ ...clientData, clientRecord, clientLogo }}
      campaignLinkMode="adminHub"
      viewerIsClient={false}
      headerDescription="Client hub — campaign dashboard"
      rangeStartISO={range.rangeStartISO}
      rangeEndISO={range.rangeEndISO}
      defaultRangeStartISO={defaultRange.rangeStartISO}
      defaultRangeEndISO={defaultRange.rangeEndISO}
      accountsContactEmail={process.env.ACCOUNTS_CONTACT_EMAIL?.trim() || null}
      webReportStatus={webStatus?.ok ? webStatus.status : null}
      hubToolbar={
        <>
          <ViewAsStartButton slug={slug} clientName={clientData.clientName} primary />
          {hasClientId ? (
            <ClientArchiveButton
              clientId={slugClientId}
              clientName={clientData.clientName}
              teamArchiveOn={archivedAt && m365Client ? teamArchiveDueOn(archivedAt) : null}
              archived={
                archivedAt
                  ? {
                      at: archivedAt,
                      by: typeof clientRecord?.archived_by === 'string' ? clientRecord.archived_by : null,
                      reason: typeof clientRecord?.archived_reason === 'string' ? clientRecord.archived_reason : null,
                    }
                  : null
              }
            />
          ) : null}
        </>
      }
      hubFacts={
        // Q715 option 3: one row per system, each with its own fix-it link. Q718: Teams is a status with its link.
        <HeaderFacts
          label="Client status"
          rows={[
            {
              label: 'Set-up',
              value:
                setupStatus === 'setting_up' ? (
                  <StatusPill
                    tone="attention"
                    size="sm"
                    label={progress ? `Day ${progress.day} of ${progress.totalDays}, ${progress.done} of ${progress.total} done` : 'Setting up'}
                  />
                ) : null,
            },
            {
              label: 'Web & search',
              value: (
                <>
                  {webStatus?.ok ? <WebSearchStatusChip status={webStatus.status} /> : null}
                  <Link className={factLink} href={webReportViewerHref(slug)}>
                    Open
                  </Link>
                </>
              ),
            },
            {
              label: 'Microsoft 365',
              value: m365Client ? (
                <>
                  <StatusPill tone="outcome" size="sm" label="Team linked" />
                  {m365Client.channelWebUrl ? (
                    <a className={factLink} href={m365Client.channelWebUrl} target="_blank" rel="noreferrer">
                      Teams
                    </a>
                  ) : null}
                  <a className={factLink} href={m365Client.webUrl} target="_blank" rel="noreferrer">
                    SharePoint
                  </a>
                  {/* Q499 (switch m365_client_general_check): the General channel's folders against the template. */}
                  {clientCode ? <ClientGeneralCheck code={clientCode} /> : null}
                </>
              ) : m365 && clientCode ? (
                <>
                  <StatusPill tone="neutral" size="sm" label="No Team" />
                  {/* Shared picker (switch m365_link_picker): only when the links read worked. */}
                  <ClientTeamPicker code={clientCode} />
                </>
              ) : null,
            },
            {
              label: 'Codex',
              value: hasClientId ? (
                <Link className={factLink} href={codexOpenHref({ client: slugClientId })}>
                  Open in Codex
                </Link>
              ) : null,
            },
            {
              label: 'Work in progress',
              value: wipOn ? (
                <Link className={factLink} href={`/client/${encodeURIComponent(slug)}/wip`}>
                  WIP view
                </Link>
              ) : null,
            },
          ]}
        />
      }
      identityRows={identity}
      hubTab={parseHubTab(sp?.tab, setupStatus === 'setting_up')}
      setupStatus={setupStatus}
      creativeMetaPageId={metaPageId}
    />
  )
}
