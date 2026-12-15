import Link from "next/link"

import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { StatTile } from "@/components/finance/sections/StatTile"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { STAGE_LABEL, OPEN_STAGES, financialYearStart, isOpen, money } from "@/lib/newBusiness/opportunity"
import { formatDateShort } from "@/lib/format/date"
import { listClientOptions, listOpportunities, listStaff } from "@/lib/newBusiness/store.server"
import { listUnlinkedChannels } from "@/lib/newBusiness/teams.server"
import { addDaysISO } from "@/lib/dates/civil"
import { getMelbourneTodayISO, toMelbourneDateString } from "@/lib/dates/melbourne"
import { pageMetadata } from "@/lib/nav/routeManifest"

import { newBusinessPageGate } from "./_components/gate"
import { ChannelLinkButton, NewOpportunityButton, OpportunitiesView } from "./_components/opportunity-ui"

export const metadata = pageMetadata("/new-business")
export const dynamic = "force-dynamic"

/**
 * New business (Q383, Luke 14 Dec 2026): one page. Totals across the top, the board (or table) of
 * opportunities, and a "Needs you" panel: next steps due this week and New Business channels not in AV.
 * Teams being unreadable never stops the page: the panel says so in one line.
 */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export default async function NewBusinessPage() {
  const gate = await newBusinessPageGate("/new-business")
  if ("page" in gate) return gate.page
  const db = getDb()
  const [rows, clients, channels, staff] = await Promise.all([listOpportunities(db), listClientOptions(db), listUnlinkedChannels(), listStaff()])

  const today = getMelbourneTodayISO()
  const fyStart = financialYearStart(today)
  const open = rows.filter((o) => isOpen(o.stage))
  const wonFy = rows.filter((o) => o.stage === "won" && o.closedAt !== null && toMelbourneDateString(o.closedAt) >= fyStart)
  const lostFy = rows.filter((o) => o.stage === "lost" && o.closedAt !== null && toMelbourneDateString(o.closedAt) >= fyStart)
  const sum = (list: typeof rows) => list.reduce((t, o) => t + (o.valueCents ?? 0), 0)
  const weekAhead = addDaysISO(today, 7)
  const due = open.filter((o) => o.nextStepDue && o.nextStepDue <= weekAhead).sort((a, b) => a.nextStepDue!.localeCompare(b.nextStepDue!))

  const freeChannels = channels.ok ? channels.channels : []
  const showPanel = due.length > 0 || freeChannels.length > 0 || !channels.ok

  return (
    <PageShell>
      <PageHeader
        title="New business"
        lede="Pitches and prospects, from first lead to won or lost. Values are expected total billing, ex GST."
        actions={<NewOpportunityButton clients={clients} me={gate.me} staff={staff} channels={freeChannels.map((c) => c.displayName)} />}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Open pipeline" state={{ status: "ready", cents: sum(open) }} figure={money(sum(open))} basisCaption={count(open.length, "open opportunity", "open opportunities")} />
        {OPEN_STAGES.slice(1).map((s) => {
          const list = open.filter((o) => o.stage === s)
          return <StatTile key={s} label={`In ${STAGE_LABEL[s]}`} state={{ status: "ready", cents: sum(list) }} figure={money(sum(list))} basisCaption={count(list.length, "opportunity", "opportunities")} />
        })}
        <StatTile label="Won this financial year" state={{ status: "ready", cents: sum(wonFy) }} figure={money(sum(wonFy))} basisCaption={`${wonFy.length} won, ${lostFy.length} lost since ${formatDateShort(fyStart)}`} />
      </div>

      <div className={`mt-8 grid gap-6 ${showPanel ? "lg:grid-cols-4" : ""}`}>
        <div className={showPanel ? "lg:col-span-3" : undefined}>
          <OpportunitiesView rows={rows} me={gate.me} staff={staff} />
        </div>
        {showPanel ? (
          <aside aria-labelledby="nb-needs">
            <Card>
              <CardHeader><CardTitle id="nb-needs">Needs you</CardTitle></CardHeader>
              <CardContent className="space-y-5 text-sm">
                <section aria-labelledby="nb-due" className="space-y-2">
                  <h3 id="nb-due" className="text-xs font-medium text-muted-foreground">Next steps due this week</h3>
                  {due.length === 0 ? (
                    <p className="text-muted-foreground">Nothing due.</p>
                  ) : (
                    <ul className="space-y-2">
                      {due.map((o) => (
                        <li key={o.id}>
                          <Link href={`/new-business/opportunities/${o.id}`} className="font-medium hover:underline">{o.name}</Link>
                          <span className="block text-xs">{o.nextStep}</span>
                          <span className={`block text-xs ${o.nextStepDue! < today ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                            {o.nextStepDue! < today ? `Overdue (${formatDateShort(o.nextStepDue)})` : `Due ${formatDateShort(o.nextStepDue)}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section aria-labelledby="nb-channels" className="space-y-2 border-t pt-4">
                  <h3 id="nb-channels" className="text-xs font-medium text-muted-foreground">Teams channels not in AV</h3>
                  {!channels.ok ? (
                    <p className="text-muted-foreground">Could not read the New Business Team: {channels.error}</p>
                  ) : freeChannels.length === 0 ? (
                    <p className="text-muted-foreground">Every channel is linked.</p>
                  ) : (
                    <ul className="space-y-2">
                      {freeChannels.map((c) => (
                        <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                          {c.webUrl ? <a href={c.webUrl} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:underline">{c.displayName}</a> : <span className="min-w-0 truncate">{c.displayName}</span>}
                          <ChannelLinkButton channel={{ id: c.id, name: c.displayName, webUrl: c.webUrl }} opportunities={rows} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </CardContent>
            </Card>
          </aside>
        ) : null}
      </div>
    </PageShell>
  )
}
