import Link from "next/link"
import { notFound, redirect } from "next/navigation"

import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { auth0 } from "@/lib/auth0"
import { BAND_LABEL, BILLING_LABEL, pct } from "@/lib/campaignPath/live"
import { clientWip } from "@/lib/campaignPath/live.server"
import { fetchClientGroupByUrlSlug } from "@/lib/clients/fetchClientRowByUrlSlug"
import { melbourneParts } from "@/lib/dates/melbourne"
import { isFeatureOn } from "@/lib/features/server"
import { formatDateShort } from "@/lib/format/date"
import { formatAUD } from "@/lib/format/money"
import { hasRole } from "@/lib/rbac"
import { formatCivilDate } from "@/lib/dates/civil"

export const dynamic = "force-dynamic"

/**
 * Client WIP view (campaign path phase F, Q322, switch client_wip_view). Staff
 * only, read only: each current campaign's step, status, approval waiting,
 * pacing flags and billing this month. Replaces the Working WIP spreadsheet
 * for campaigns; anything not a campaign, and anything about people, stays there.
 */
export default async function ClientWipPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const session = await auth0.getSession()
  if (!session?.user) redirect(`/auth/login?returnTo=/client/${encodeURIComponent(slug)}/wip`)
  if (!hasRole(session.user, ["admin"])) redirect("/dashboard")
  if (!(await isFeatureOn("client_wip_view"))) notFound()
  const group = await fetchClientGroupByUrlSlug(slug)
  if (!group) notFound()
  const ids = group.members.map((m) => Number(m.id)).filter((n) => Number.isInteger(n) && n > 0)
  const today = melbourneParts(new Date()).ymd
  const wip = await clientWip(ids, today)
  const name = String(group.anchor.mp_client_name ?? group.anchor.clientname_input ?? slug)
  const monthName = formatCivilDate(wip.month, { month: "long" })

  return (
    <PageShell>
      <PageHeader
        title={`${name} WIP`}
        punctuate={false}
        lede="Each current campaign: its step, status, approval, pacing and billing this month. Read only. Non-campaign items and anything about people stay in the WIP spreadsheet."
        meta={
          <>
            <span>{wip.pacingAsOf ? `Pacing as of ${formatDateShort(wip.pacingAsOf)}` : "No pacing snapshot stored yet"}</span>
            <Link className="underline underline-offset-4" href={`/client/${encodeURIComponent(slug)}`}>
              Back to the client hub
            </Link>
          </>
        }
      />
      {wip.rows.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No current campaigns.</p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Current campaigns for {name}</caption>
            <thead className="text-left text-muted-foreground">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Campaign</th>
                <th scope="col" className="py-2 pr-4 font-medium">Step</th>
                <th scope="col" className="py-2 pr-4 font-medium">Status</th>
                <th scope="col" className="py-2 pr-4 font-medium">Approval</th>
                <th scope="col" className="py-2 pr-4 font-medium">Pacing</th>
                <th scope="col" className="py-2 font-medium">Billing {monthName}</th>
              </tr>
            </thead>
            <tbody>
              {wip.rows.map((r) => {
                const step = r.path.now == null ? null : r.path.steps[r.path.now - 1]
                return (
                  <tr key={r.mba} className="border-t align-top">
                    <th scope="row" className="py-2 pr-4 text-left font-normal">
                      <Link className="font-medium underline underline-offset-4" href={`/mediaplans/mba/${encodeURIComponent(r.mba)}/edit`}>
                        {r.campaignName || r.mba}
                      </Link>
                      <div className="text-muted-foreground">
                        {r.mba}
                        {r.start || r.end ? `, ${r.start ? formatDateShort(r.start) : "?"} to ${r.end ? formatDateShort(r.end) : "?"}` : ""}
                      </div>
                    </th>
                    <td className="py-2 pr-4">{step ? `${r.path.now}. ${step.label}` : "–"}</td>
                    <td className="py-2 pr-4">{r.status || "–"}</td>
                    <td className="py-2 pr-4">{r.approvalWaiting ? "Waiting on the client" : "–"}</td>
                    <td className="py-2 pr-4">
                      {r.pacing.length === 0
                        ? "–"
                        : r.pacing.map((p, i) => (
                            <div key={i}>
                              {BAND_LABEL[p.band]}: {p.channel}, {pct(p.deliveredPct)} delivered, {pct(p.timeElapsedPct)} time
                            </div>
                          ))}
                    </td>
                    <td className="py-2">
                      {BILLING_LABEL[r.billing.state]}
                      {r.billing.state !== "not_approved" ? `, ${formatAUD(r.billing.totalDollars)} ex GST` : ""}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </PageShell>
  )
}
