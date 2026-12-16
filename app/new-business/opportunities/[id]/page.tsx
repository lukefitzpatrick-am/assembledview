import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { getDb } from "@/db"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { StartSetupDialog } from "@/components/client-hub/StartSetupDialog"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingState } from "@/components/ui/states"
import { StatusPill } from "@/components/ui/status-pill"
import { ProjectBoardClient } from "@/components/tasks/ProjectBoardClient"
import { setupForOpportunity } from "@/lib/clientOnboarding/store.server"
import { formatDateShort } from "@/lib/format/date"
import { money, STAGE_LABEL, STAGE_TONE, STAGES, type Stage } from "@/lib/newBusiness/opportunity"
import { codexPitchOn } from "@/lib/newBusiness/codex.server"
import { getOpportunity, listClientOptions, listStaff } from "@/lib/newBusiness/store.server"
import { listChannelFiles, listUnlinkedChannels, type ChannelFiles } from "@/lib/newBusiness/teams.server"
import { pageMetadata } from "@/lib/nav/routeManifest"

import { newBusinessPageGate } from "../../_components/gate"
import { EditOpportunity, LinkExistingChannel, RetryButton } from "../../_components/opportunity-ui"

export const metadata = pageMetadata("/new-business/opportunities/[id]")
export const dynamic = "force-dynamic"

const TEAMS_TEXT: Record<string, string> = {
  none: "No channel yet.",
  pending: "Being set up, or stopped part way. Press Retry to finish it.",
  failed: "The set-up failed.",
  ready: "Channel and folders made by AV.",
  linked: "Linked to a channel that was already there.",
}

export default async function OpportunityPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string; lost?: string; setup?: string }> }) {
  const { id: raw } = await params
  const gate = await newBusinessPageGate(`/new-business/opportunities/${raw}`)
  if ("page" in gate) return gate.page
  const id = Number(raw)
  const db = getDb()
  const found = Number.isSafeInteger(id) && id > 0 ? await getOpportunity(db, id) : null
  if (!found) notFound()
  const { row: o, events } = found
  const noChannel = o.teamsStatus === "none" || o.teamsStatus === "failed"
  const won = o.stage === "won"
  const [clients, codexOn, sp, staff, files, free, setup] = await Promise.all([
    listClientOptions(db, o.clientId),
    codexPitchOn(),
    searchParams,
    listStaff(),
    o.folderItemId ? listChannelFiles(o.folderItemId) : Promise.resolve(null),
    noChannel ? listUnlinkedChannels() : Promise.resolve(null),
    won ? setupForOpportunity(o.id).catch(() => null) : Promise.resolve(null),
  ])
  const owner = staff.find((p) => p.email === o.ownerEmail)?.name ?? o.ownerEmail
  const current = STAGES.indexOf(o.stage as Stage)

  return (
    <PageShell>
      <p className="mb-2 text-sm"><Link href="/new-business" className="hover:underline">New business</Link></p>
      <PageHeader title={o.name} lede={`${o.clientName ? `${o.clientName}, ` : ""}${money(o.valueCents)} total billing (ex GST). Owner ${owner}.`} />
      {sp.note ? <p role="status" className="mb-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">{sp.note}</p> : null}
      {sp.lost ? <p role="status" className="mb-4 rounded-md border p-3 text-sm">To mark it Lost, pick Lost as the stage below and say why.</p> : null}

      <ol className="mb-6 flex flex-wrap gap-2" aria-label="Stage">
        {STAGES.map((s, i) => (
          <li key={s}>
            <StatusPill tone={s === o.stage ? STAGE_TONE[s] : "neutral"} dot={s === o.stage} label={`${STAGE_LABEL[s]}${s === o.stage ? " (now)" : i < current && current < 3 ? " ✓" : ""}`} />
          </li>
        ))}
      </ol>

      {/* CC2 won handover, first on the page once Won: a won prospect becomes a client being set up, linked both ways. */}
      {won ? (
        <Card className="mb-6 border-primary">
          <CardHeader><CardTitle>{setup || o.clientId ? "Client" : "Next: set up the client"}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {setup ? (
              <p>
                {setup.status === "setting_up" ? "Being set up as " : "Set up as "}
                {setup.slug ? <Link className="underline" href={`/client/${encodeURIComponent(setup.slug)}?tab=onboarding`}>{setup.name}</Link> : setup.name}
                {setup.status === "setting_up" ? ". Its Onboarding tab has the checklist." : "."}
              </p>
            ) : o.clientId ? (
              <p>Won for {o.clientName ?? "an existing client"}. Start its campaign from the client page.</p>
            ) : (
              <>
                <p>Won. Start the client set-up: AV saves the client with status Setting up and opens its onboarding checklist.</p>
                <StartSetupDialog endpoint={`/api/new-business/opportunities/${o.id}/client`} triggerLabel="Start client set-up" defaultName={o.name} defaultLead={o.ownerEmail} defaultOpen={sp.setup === "1"} />
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Q388: Teams first (after the Won client step), its links are what people open most. */}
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
              {free?.ok ? <LinkExistingChannel o={o} channels={free.channels.map((c) => ({ id: c.id, name: c.displayName, webUrl: c.webUrl }))} /> : null}
            </div>
          ) : null}
          {free && !free.ok ? <p className="text-muted-foreground">Could not list the New Business channels: {free.error}</p> : null}
          {files ? <FolderContents files={files} /> : o.teamsStatus === "linked" && !o.nda ? <p className="text-muted-foreground">No folder with this channel&apos;s name was found in the New Business files.</p> : null}
        </CardContent>
      </Card>

      {/* Luke, 16 Dec: manage the pitch here. The Codex project board and list, tasks open in the side panel. */}
      {codexOn ? (
        o.codexProjectId ? (
          <Card className="mb-6">
            <CardContent className="pt-6">
              <Suspense fallback={<LoadingState rows={4} />}>
                <ProjectBoardClient projectId={o.codexProjectId} embedded />
              </Suspense>
            </CardContent>
          </Card>
        ) : (
          <Card className="mb-6">
            <CardHeader><CardTitle>Pitch project</CardTitle></CardHeader>
            <CardContent className="text-sm"><RetryButton id={o.id} what="codex" label="Make the pitch project" /></CardContent>
          </Card>
        )
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Details</CardTitle></CardHeader>
          <CardContent><EditOpportunity o={o} clients={clients} me={gate.me} staff={staff} /></CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Stage history</CardTitle></CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm">
                {events.map((e) => (
                  <li key={e.id}>
                    {formatDateShort(e.changedAt)}: {e.fromStage ? `${STAGE_LABEL[e.fromStage as Stage] ?? e.fromStage} to ` : "Made as "}{STAGE_LABEL[e.toStage as Stage] ?? e.toStage}, {staff.find((p) => p.email === e.changedBy)?.name ?? e.changedBy}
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

/** The pitch folder in SharePoint: what is in it, and one level into each subfolder. Links open SharePoint. */
function FolderContents({ files }: { files: ChannelFiles }) {
  if (!files.ok) return <p className="text-muted-foreground">Could not read the folder: {files.error}</p>
  if (files.items.length === 0) return <p className="text-muted-foreground">The folder is empty.</p>
  const fileRow = (f: { id: string; name: string; webUrl: string; modified: string | null }) => (
    <li key={f.id} className="flex justify-between gap-3">
      <a href={f.webUrl} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:underline">{f.name}</a>
      <span className="shrink-0 text-xs text-muted-foreground">{f.modified ? formatDateShort(f.modified) : ""}</span>
    </li>
  )
  return (
    <section aria-labelledby="nb-files" className="space-y-3 border-t pt-4">
      <h3 id="nb-files" className="font-medium">Files</h3>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {files.items.filter((f) => f.isFolder).map((f) => (
          <div key={f.id} className="rounded-md border p-3">
            <a href={f.webUrl} target="_blank" rel="noreferrer" className="font-medium hover:underline">{f.name}</a>
            {f.children === null ? (
              <p className="mt-1 text-xs text-muted-foreground">Open it in SharePoint to see inside.</p>
            ) : f.children.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">Empty</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {f.children.slice(0, 8).map((c) => fileRow({ ...c, name: c.isFolder ? `${c.name}/` : c.name }))}
                {f.children.length > 8 ? <li className="text-xs text-muted-foreground">and {f.children.length - 8} more</li> : null}
              </ul>
            )}
          </div>
        ))}
      </div>
      {files.items.some((f) => !f.isFolder) ? <ul className="space-y-1">{files.items.filter((f) => !f.isFolder).map(fileRow)}</ul> : null}
    </section>
  )
}
