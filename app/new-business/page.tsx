import Link from "next/link"

import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { MetricCard } from "@/components/ui/MetricCard"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { STAGE_LABEL, OPEN_STAGES, financialYearStart, isOpen } from "@/lib/newBusiness/opportunity"
import { listClientOptions, listOpportunities } from "@/lib/newBusiness/store.server"
import { listUnlinkedChannels } from "@/lib/newBusiness/teams.server"
import { addDaysISO } from "@/lib/dates/civil"
import { getMelbourneTodayISO, toMelbourneDateString } from "@/lib/dates/melbourne"
import { pageMetadata } from "@/lib/nav/routeManifest"

import { newBusinessPageGate } from "./_components/gate"
import { LinkChannelButton, NewOpportunityButton, money } from "./_components/opportunity-ui"

export const metadata = pageMetadata("/new-business")
export const dynamic = "force-dynamic"

/** New business home: the pipeline at a glance, next steps due and New Business channels not yet in AV. */
export default async function NewBusinessHome() {
  const gate = await newBusinessPageGate("/new-business")
  if ("page" in gate) return gate.page
  const db = getDb()
  const [rows, clients, channels] = await Promise.all([listOpportunities(db), listClientOptions(db), listUnlinkedChannels()])

  const today = getMelbourneTodayISO()
  const fyStart = financialYearStart(today)
  const open = rows.filter((o) => isOpen(o.stage))
  const wonFy = rows.filter((o) => o.stage === "won" && o.closedAt !== null && toMelbourneDateString(o.closedAt) >= fyStart)
  const lostFy = rows.filter((o) => o.stage === "lost" && o.closedAt !== null && toMelbourneDateString(o.closedAt) >= fyStart)
  const sum = (list: typeof rows) => list.reduce((t, o) => t + (o.valueCents ?? 0), 0)
  const weekAhead = addDaysISO(today, 7)
  const due = open.filter((o) => o.nextStepDue && o.nextStepDue <= weekAhead).sort((a, b) => a.nextStepDue!.localeCompare(b.nextStepDue!))

  return (
    <PageShell>
      <PageHeader
        title="New business"
        lede="Pitches and prospects, from first lead to won or lost. Values are expected total billing, ex GST."
        actions={<NewOpportunityButton clients={clients} me={gate.me} />}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Open pipeline" value={money(sum(open))} unit={`${open.length} open`} />
        {OPEN_STAGES.slice(1).map((s) => {
          const list = open.filter((o) => o.stage === s)
          return <MetricCard key={s} label={`In ${STAGE_LABEL[s]}`} value={money(sum(list))} unit={`${list.length}`} />
        })}
        <MetricCard label="Won this financial year" value={money(sum(wonFy))} unit={`${wonFy.length} won, ${lostFy.length} lost`} />
      </div>

      <section className="mt-8 space-y-3" aria-labelledby="nb-due">
        <h2 id="nb-due" className="text-lg font-semibold">Next steps due this week</h2>
        {due.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing due in the next 7 days.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Due</TableHead><TableHead>Opportunity</TableHead><TableHead>Next step</TableHead><TableHead>Owner</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {due.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className={o.nextStepDue! < today ? "font-medium text-destructive" : undefined}>{o.nextStepDue}{o.nextStepDue! < today ? " (overdue)" : ""}</TableCell>
                  <TableCell><Link href={`/new-business/opportunities/${o.id}`} className="hover:underline">{o.name}</Link></TableCell>
                  <TableCell>{o.nextStep}</TableCell>
                  <TableCell>{o.ownerEmail}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="mt-8 space-y-3" aria-labelledby="nb-channels">
        <h2 id="nb-channels" className="text-lg font-semibold">Channels not in AV</h2>
        <p className="text-sm text-muted-foreground">Prospect channels in the New Business Team that have no opportunity here yet. Linking one changes nothing in Teams.</p>
        {!channels.ok ? (
          <p className="text-sm text-muted-foreground">Could not read the New Business Team: {channels.error}</p>
        ) : channels.channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every channel is linked.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {channels.channels.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                {c.webUrl ? <a href={c.webUrl} target="_blank" rel="noreferrer" className="hover:underline">{c.displayName}</a> : <span>{c.displayName}</span>}
                <LinkChannelButton channelId={c.id} name={c.displayName} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </PageShell>
  )
}
