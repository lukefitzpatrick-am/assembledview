import Link from "next/link"
import { notFound } from "next/navigation"

import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { StatusPill } from "@/components/ui/status-pill"
import { formatDateShort } from "@/lib/format/date"
import { money, STAGE_LABEL, STAGE_TONE, STAGES, type Stage } from "@/lib/newBusiness/opportunity"
import { codexPitchOn } from "@/lib/newBusiness/codex.server"
import { getOpportunity, listClientOptions } from "@/lib/newBusiness/store.server"
import { pageMetadata } from "@/lib/nav/routeManifest"

import { newBusinessPageGate } from "../../_components/gate"
import { EditOpportunity, RetryButton } from "../../_components/opportunity-ui"

export const metadata = pageMetadata("/new-business/opportunities/[id]")
export const dynamic = "force-dynamic"

const TEAMS_TEXT: Record<string, string> = {
  none: "No channel yet.",
  pending: "Being set up, or stopped part way. Press Retry to finish it.",
  failed: "The set-up failed.",
  ready: "Channel and folders made by AV.",
  linked: "Linked to a channel that was already there.",
}

export default async function OpportunityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string; lost?: string }> }) {
  const { id: raw } = await params
  const gate = await newBusinessPageGate(`/new-business/opportunities/${raw}`)
  if ("page" in gate) return gate.page
  const id = Number(raw)
  const db = getDb()
  const found = Number.isSafeInteger(id) && id > 0 ? await getOpportunity(db, id) : null
  if (!found) notFound()
  const { row: o, events } = found
  const [clients, codexOn, sp] = await Promise.all([listClientOptions(db), codexPitchOn(), searchParams])
  const current = STAGES.indexOf(o.stage as Stage)

  return (
    <PageShell>
      <p className="mb-2 text-sm"><Link href="/new-business" className="hover:underline">New business</Link></p>
      <PageHeader title={o.name} lede={`${o.clientName ? `${o.clientName}, ` : ""}${money(o.valueCents)} total billing (ex GST). Owner ${o.ownerEmail}.`} />
      {sp.note ? <p role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">{sp.note}</p> : null}
      {sp.lost ? <p role="status" className="mb-4 rounded-md border p-3 text-sm">To mark it Lost, pick Lost as the stage below and say why.</p> : null}

      <ol className="mb-6 flex flex-wrap gap-2" aria-label="Stage">
        {STAGES.map((s, i) => (
          <li key={s}>
            <StatusPill tone={s === o.stage ? STAGE_TONE[s] : "neutral"} dot={s === o.stage} label={`${STAGE_LABEL[s]}${s === o.stage ? " (now)" : i < current && current < 3 ? " ✓" : ""}`} />
          </li>
        ))}
      </ol>

      {/* Q388: Teams first, its links are what people open most. */}
      <Card className="mb-6">
        <CardHeader><CardTitle>Teams</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>{TEAMS_TEXT[o.teamsStatus] ?? o.teamsStatus}{o.nda ? " Private channel (NDA): AV makes no folders in it." : ""}</p>
          {o.teamsError ? <p className="text-destructive">{o.teamsError}</p> : null}
          {o.channelWebUrl ? <p><a className="underline" href={o.channelWebUrl} target="_blank" rel="noreferrer">Open the channel</a></p> : null}
          {o.folderWebUrl ? <p><a className="underline" href={o.folderWebUrl} target="_blank" rel="noreferrer">Open the folders</a></p> : null}
          {o.teamsStatus === "none" || o.teamsStatus === "pending" || o.teamsStatus === "failed" ? (
            <div className="flex flex-wrap gap-2">
              <RetryButton id={o.id} what="teams" label={o.teamsStatus === "none" ? "Make the channel" : "Retry"} />
              {o.teamsStatus !== "pending" ? <RetryButton id={o.id} what="link" label="Link the existing channel" /> : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Details</CardTitle></CardHeader>
          <CardContent><EditOpportunity o={o} clients={clients} me={gate.me} /></CardContent>
        </Card>
        <div className="space-y-6">
          {codexOn ? (
            <Card>
              <CardHeader><CardTitle>Codex</CardTitle></CardHeader>
              <CardContent className="text-sm">
                {o.codexProjectId ? <Link className="underline" href={`/tasks/projects/${o.codexProjectId}`}>Open the pitch project</Link> : <RetryButton id={o.id} what="codex" label="Make the pitch project" />}
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader><CardTitle>Stage history</CardTitle></CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm">
                {events.map((e) => (
                  <li key={e.id}>
                    {formatDateShort(e.changedAt)}: {e.fromStage ? `${STAGE_LABEL[e.fromStage as Stage] ?? e.fromStage} to ` : "Made as "}{STAGE_LABEL[e.toStage as Stage] ?? e.toStage}, {e.changedBy}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  )
}
