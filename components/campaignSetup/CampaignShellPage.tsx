"use client"

/**
 * The campaign page for a campaign made by Create campaign (phase A), before
 * it has a plan: header, Teams card, team, brief files, first tasks, response
 * date and Start the plan. A campaign with a plan version opens its edit page
 * as before. Staff only.
 *
 * Teams: with ?setup=1 straight after Create, the page runs Set up in Teams
 * once (phase 1, unchanged) for the account lead and team. Otherwise, or if it
 * stopped part way, it offers Set up in Teams / Finish Teams set-up. Once the
 * campaign's folder is linked, any brief files still held are filed in 01. Brief.
 * With &next=plan (Create and add media now) the page then opens the plan form
 * for this campaign, unless Teams stopped or a brief file or warning needs reading.
 */
import { failureText } from "@/lib/http/readApiError"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useCallback, useEffect, useRef, useState } from "react"

import { CampaignPathStrip } from "@/components/campaignPath/CampaignPathStrip"
import { CampaignResponsesButton } from "@/components/campaignPath/CampaignResponsesButton"
import { fileHeldBriefs } from "@/components/campaignSetup/fileHeldBriefs"
import { CampaignFolderCheck } from "@/components/m365/CampaignFolderCheck"
import { CampaignM365Links } from "@/components/m365/CampaignM365Links"
import { LinkExistingChannelButton } from "@/components/m365/LinkExistingChannelButton"
import { LinkExistingFolderPicker } from "@/components/m365/LinkExistingFolderPicker"
import { M365OpenLinks } from "@/components/m365/M365OpenLinks"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { DateInput } from "@/components/ui/date-input"
import { Input } from "@/components/ui/input"
import type { CampaignBriefFile } from "@/db/schema/campaignSetups"
import { codexGet } from "@/lib/codex/readFetch"
import { melbourneParts } from "@/lib/dates/melbourne"
import { clientFeatureOn } from "@/lib/features/client"
import { formatAUD } from "@/lib/format/money"

type Shell = {
  mba: string
  clientName: string
  campaignName: string
  status: string
  start: string | null
  end: string | null
  budgetCents: number | null
  accountLead: string
  team: string[]
  responseDue: string
  approvalDue: string | null
  teamsSkippedReason: string | null
  briefFiles: CampaignBriefFile[]
  hasVersion: boolean
}
type LinkRow = { webUrl: string; channelWebUrl: string | null; status?: string; lastError?: string | null; name?: string }
type Task = { id: number; title: string; due_date: string | null; status: string }

const CARD = "space-y-3 rounded-card border border-border bg-card p-4"

export function CampaignShellPage({ mba }: { mba: string }) {
  const router = useRouter()
  const params = useSearchParams()
  const [shell, setShell] = useState<Shell | null | undefined>(undefined)
  const [link, setLink] = useState<LinkRow | null | undefined>(undefined)
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [teamsMsg, setTeamsMsg] = useState<string | null>(null)
  const [clash, setClash] = useState(false)
  const [running, setRunning] = useState(false)
  const [fileMsg, setFileMsg] = useState<string | null>(null)
  const [dates, setDates] = useState<{ start: string; end: string } | null>(null)
  const [dateMsg, setDateMsg] = useState<string | null>(null)
  const [cancelAsk, setCancelAsk] = useState(false)
  const [cancelMsg, setCancelMsg] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const autoRan = useRef(false)
  const filing = useRef(false)
  const alive = useRef(true)

  const loadShell = useCallback(async () => {
    const res = await fetch(`/api/campaigns/setup?mba=${encodeURIComponent(mba)}`).catch(() => null)
    if (res?.status === 404) {
      // Not made by Create campaign (or the switch is off): the edit page is the campaign page.
      router.replace(`/mediaplans/mba/${encodeURIComponent(mba)}/edit`)
      return null
    }
    const b = res?.ok ? ((await res.json().catch(() => null)) as { shell?: Shell } | null) : null
    const s = b?.shell ?? null
    if (s?.hasVersion) {
      router.replace(`/mediaplans/mba/${encodeURIComponent(mba)}/edit`)
      return null
    }
    setShell(s)
    return s
  }, [mba, router])

  const loadLink = useCallback(async () => {
    const res = await fetch(`/api/admin/m365-links?mba=${encodeURIComponent(mba)}`).catch(() => null)
    const b = res?.ok ? ((await res.json().catch(() => null)) as { link?: LinkRow | null } | null) : null
    const l = res?.ok ? (b?.link ?? null) : null
    setLink(l)
    return l
  }, [mba])

  /** One file per call (each call stays inside the time limit); fileHeldBriefs calls again while there is more. True when all filed. */
  const fileBriefs = useCallback(
    async (retryFailed = false) => {
      if (filing.current) return false
      filing.current = true
      setFileMsg("Filing the brief in 01. Brief…")
      const r = await fileHeldBriefs(mba, retryFailed)
      filing.current = false
      setFileMsg(r.error ?? (r.failed ? `${r.failed} brief file(s) could not be filed; see below.` : null))
      await loadShell()
      return !r.error && !r.failed
    },
    [mba, loadShell],
  )

  const runTeams = useCallback(
    async (s: Shell) => {
      setRunning(true)
      setClash(false)
      setTeamsMsg("Setting up in Teams: the channel, the folders and the team. This takes up to a minute.")
      const people = [...new Set([s.accountLead, ...s.team])]
      const res = await fetch("/api/admin/m365-links/campaign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mba, people }) }).catch(() => null)
      const b = ((await res?.json().catch(() => null)) ?? {}) as { error?: string; madeFolders?: number; reusedFolders?: number; peopleFailed?: { email: string }[] }
      setRunning(false)
      let ok = Boolean(res?.ok)
      if (!res?.ok) {
        setClash(res?.status === 409 && /already in this client's Team/.test(b.error ?? ""))
        setTeamsMsg(b.error ?? "Teams set-up stopped. Use Finish Teams set-up to carry on.")
      } else {
        const failed = b.peopleFailed ?? []
        if (failed.length) ok = false
        setTeamsMsg(
          `Teams is ready: channel and ${(b.madeFolders ?? 0) + (b.reusedFolders ?? 0)} folders.` +
            (failed.length ? ` Not added to the Team: ${failed.map((f) => f.email).join(", ")}. Add them in Teams.` : ""),
        )
      }
      const l = await loadLink()
      ok = ok && (l?.status ?? "ready") === "ready"
      if (l?.status === "ready" && s.briefFiles.some((f) => !f.filedAt)) ok = (await fileBriefs()) && ok
      return ok
    },
    [mba, loadLink, fileBriefs],
  )

  useEffect(() => {
    void (async () => {
      // Read before the URL is tidied: go on to the plan only when nothing on this page needs reading.
      const toPlan = params.get("next") === "plan" && !params.get("briefFailed") && !params.get("warn")
      const page = `/mediaplans/mba/${encodeURIComponent(mba)}`
      // Tidy the URL first so Back from the plan form lands on this page, not on Create again; skip if they have left.
      const toPlanNow = () => {
        if (!alive.current) return
        window.history.replaceState(null, "", page)
        router.push(`/mediaplans/create?mba=${encodeURIComponent(mba)}`)
      }
      const s = await loadShell()
      if (!s) return
      const l = await loadLink()
      if (l && (l.status ?? "ready") === "ready") {
        const filed = s.briefFiles.some((f) => !f.filedAt && !f.filedError) ? await fileBriefs() : true
        if (toPlan && filed) toPlanNow()
      } else if (params.get("setup") === "1" && !s.teamsSkippedReason && !autoRan.current && clientFeatureOn("m365_campaign_create")) {
        autoRan.current = true
        // Drop ?setup=1 so a reload doesn't press it again.
        router.replace(page)
        if ((await runTeams(s)) && toPlan) toPlanNow()
      } else if (toPlan) {
        toPlanNow()
      }
    })()
    codexGet(`tasks?mba_number=${encodeURIComponent(mba)}&per_page=8&sort=due_asc`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { items?: Task[] } | null) => setTasks(b?.items ?? null))
      .catch(() => setTasks(null))
    alive.current = true
    return () => {
      alive.current = false
    }
    // Run once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mba])

  async function saveDates() {
    if (!dates) return
    const res = await fetch("/api/campaigns/setup", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mba, ...dates }) }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { error?: string; ref?: string }
    setDateMsg(res?.ok ? "Dates saved. Task dates were not moved." : failureText({ message: b.error ?? "The dates couldn't be saved. Nothing was saved.", ref: b.ref }))
    if (res?.ok) {
      setDates(null)
      await loadShell()
    }
  }

  if (shell === undefined) return <PageShell><p className="text-sm text-muted-foreground">Loading the campaign.</p></PageShell>
  if (shell === null) return <PageShell><p className="text-sm text-muted-foreground">This campaign could not be loaded.</p></PageShell>

  const linked = link && (link.status ?? "ready") === "ready"
  const briefFailed = params.get("briefFailed")
  const warn = params.get("warn")
  const cancelled = shell.status.toLowerCase() === "cancelled"
  // Q297: a campaign with no plan whose end date has passed is offered Cancel (phase C, with the strip).
  const offerCancel = !cancelled && clientFeatureOn("campaign_path_strip") && Boolean(shell.end) && melbourneParts(new Date()).ymd > String(shell.end).slice(0, 10)
  const cancelShell = async () => {
    setCancelMsg(null)
    setCancelling(true)
    const res = await fetch(`/api/mediaplans/mba/${encodeURIComponent(shell.mba)}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "cancelled" }),
    }).catch(() => null)
    const b = res ? ((await res.json().catch(() => ({}))) as { error?: string }) : {}
    setCancelling(false)
    if (!res?.ok) return setCancelMsg(b.error || "Could not cancel. Try again.")
    setCancelAsk(false)
    await loadShell()
  }

  return (
    <PageShell>
      <PageHeader
        title={shell.campaignName}
        lede={`${shell.clientName} · ${shell.mba} · ${cancelled ? "Cancelled" : "Planned"} · No plan yet`}
        actions={
          cancelled ? null : (
            <div className="flex flex-wrap items-center gap-2">
              {offerCancel ? (
                cancelAsk ? (
                  <>
                    <span className="text-sm text-muted-foreground">Cancel this campaign? It ended with no plan.</span>
                    <Button variant="outline" disabled={cancelling} onClick={() => void cancelShell()}>Yes, cancel it</Button>
                    <Button variant="ghost" onClick={() => setCancelAsk(false)}>Keep it</Button>
                  </>
                ) : (
                  <Button variant="outline" onClick={() => setCancelAsk(true)}>Cancel campaign</Button>
                )
              ) : null}
              <CampaignResponsesButton mbaNumber={shell.mba} />
              <Button asChild variant="action">
                <Link href={`/mediaplans/create?mba=${encodeURIComponent(shell.mba)}`}>Add media</Link>
              </Button>
            </div>
          )
        }
      />
      {/* Remounts when the Teams link or the status changes, so the steps read again. */}
      <CampaignPathStrip key={`${link === undefined ? "loading" : (link?.status ?? (link ? "ready" : "none"))}-${shell.status}`} mbaNumber={shell.mba} />
      {cancelMsg ? <p className="text-sm text-destructive" role="alert">{cancelMsg}</p> : null}
      {briefFailed ? <p className="text-sm text-destructive">These brief files did not upload: {briefFailed}. Add them in Teams once it is set up.</p> : null}
      {warn ? <p className="text-sm text-tone-attention-fg">{warn}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={CARD} aria-labelledby="teams-h">
          <h2 id="teams-h" className="text-base font-medium text-foreground">Teams</h2>
          {link === undefined ? (
            <p className="text-sm text-muted-foreground">Checking Teams.</p>
          ) : linked ? (
            <>
              <M365OpenLinks link={link} folderLabel="Open folder" />
              <CampaignFolderCheck mba={shell.mba} />
            </>
          ) : (
            <>
              {shell.teamsSkippedReason ? <p className="text-sm text-muted-foreground">Not set up in Teams at Create: {shell.teamsSkippedReason}</p> : null}
              {link?.status ? <p className="text-sm text-muted-foreground">Teams: not finished.{link.lastError ? ` Last time: ${link.lastError}` : ""}</p> : null}
              {clash ? (
                <div className="space-y-2 text-sm">
                  <p>A channel with this campaign&apos;s name is already in the client&apos;s Team. Link it to this campaign instead; nothing in Teams is changed.</p>
                  <LinkExistingChannelButton
                    mba={shell.mba}
                    onLinked={() => {
                      setClash(false)
                      setTeamsMsg("Linked to the existing channel.")
                      void loadLink().then((l) => {
                        if (l && (l.status ?? "ready") === "ready" && shell.briefFiles.some((f) => !f.filedAt)) void fileBriefs()
                      })
                    }}
                  />
                </div>
              ) : null}
              {clientFeatureOn("m365_campaign_create") ? (
                running ? null : link?.status || !shell.teamsSkippedReason ? (
                  <>
                    <Button size="sm" variant="outline" onClick={() => void runTeams(shell)}>
                      {link?.status ? "Finish Teams set-up" : "Set up in Teams"}
                    </Button>
                    {link?.status ? null : (
                      <LinkExistingFolderPicker
                        mba={shell.mba}
                        onLinked={(name) => {
                          setClash(false)
                          // Briefs are not filed straight away: a near-miss "01 Briefs" would get a second
                          // "01. Brief" beside it. Fix in the audit first, then File the brief now.
                          setTeamsMsg(`Linked to "${name}". Nothing in Teams was changed. Check the Teams audit below, then file the brief.`)
                          void loadLink()
                        }}
                      />
                    )}
                  </>
                ) : (
                  <CampaignM365Links mbaNumber={shell.mba} />
                )
              ) : null}
            </>
          )}
          {teamsMsg ? <p className="text-sm text-muted-foreground" role="status">{teamsMsg}</p> : null}
        </section>

        <section className={CARD} aria-labelledby="facts-h">
          <h2 id="facts-h" className="text-base font-medium text-foreground">Campaign</h2>
          <dl className="grid grid-cols-[10rem_1fr] gap-y-1 text-sm">
            <dt className="text-muted-foreground">Dates</dt>
            <dd>
              {dates ? (
                <span className="flex flex-wrap items-center gap-2">
                  <DateInput className="h-8 w-40" value={dates.start} onValueChange={(v) => setDates({ ...dates, start: v })} />
                  <DateInput className="h-8 w-40" value={dates.end} onValueChange={(v) => setDates({ ...dates, end: v })} />
                  <Button size="sm" onClick={saveDates}>Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setDates(null)}>Cancel</Button>
                </span>
              ) : (
                <>
                  {shell.start ?? "?"} to {shell.end ?? "?"}{" "}
                  {cancelled ? null : (
                    <Button size="sm" variant="ghost" onClick={() => setDates({ start: shell.start ?? "", end: shell.end ?? "" })}>
                      Change
                    </Button>
                  )}
                </>
              )}
            </dd>
            <dt className="text-muted-foreground">Response due</dt>
            <dd>{shell.responseDue || "Not set"}</dd>
            <dt className="text-muted-foreground">Client approval by</dt>
            <dd>{shell.approvalDue ?? "Not set"}</dd>
            <dt className="text-muted-foreground">Budget ex GST</dt>
            <dd>{shell.budgetCents == null ? "Not set" : formatAUD(shell.budgetCents / 100)}</dd>
          </dl>
          {dateMsg ? <p className="text-sm text-muted-foreground">{dateMsg}</p> : null}
        </section>

        <section className={CARD} aria-labelledby="people-h">
          <h2 id="people-h" className="text-base font-medium text-foreground">Team</h2>
          <ul className="text-sm">
            <li>{shell.accountLead} (account lead)</li>
            {shell.team.filter((t) => t !== shell.accountLead).map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>

        <section className={CARD} aria-labelledby="brief-h">
          <h2 id="brief-h" className="text-base font-medium text-foreground">Brief</h2>
          {shell.briefFiles.length === 0 ? (
            <p className="text-sm text-muted-foreground">No brief files were added at Create.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {shell.briefFiles.map((f) => (
                <li key={f.pathname}>
                  {f.filedAt ? (
                    f.filedWebUrl ? (
                      <a className="underline underline-offset-4" href={f.filedWebUrl} target="_blank" rel="noreferrer">
                        {f.filedName ?? f.name}
                      </a>
                    ) : (
                      f.filedName ?? f.name
                    )
                  ) : (
                    f.name
                  )}{" "}
                  <span className="text-muted-foreground">
                    {f.filedAt ? "filed in 01. Brief" : f.filedError ? `not filed: ${f.filedError}` : "held in AV until Teams is set up"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {linked && shell.briefFiles.some((f) => !f.filedAt) ? (
            <Button size="sm" variant="outline" onClick={() => void fileBriefs(true)}>
              File the brief now
            </Button>
          ) : null}
          {fileMsg ? <p className="text-sm text-muted-foreground" role="status">{fileMsg}</p> : null}
        </section>

        <section className={`${CARD} lg:col-span-2`} aria-labelledby="tasks-h">
          <h2 id="tasks-h" className="text-base font-medium text-foreground">First tasks</h2>
          {tasks === null ? (
            <p className="text-sm text-muted-foreground">Tasks are on the <Link className="underline underline-offset-4" href="/tasks">Tasks</Link> page.</p>
          ) : tasks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tasks yet.</p>
          ) : (
            <ul className="text-sm">
              {tasks.map((t) => (
                <li key={t.id} className="flex justify-between gap-3">
                  <span>{t.title}</span>
                  <span className="num text-muted-foreground">{t.due_date ?? ""}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageShell>
  )
}
