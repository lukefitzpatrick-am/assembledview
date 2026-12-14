"use client"

/**
 * Create campaign (phase A, switch campaign_shell_create). One page: the brief
 * drop zone, the campaign facts, the team, Set up in Teams and the tasks, with
 * a box that says what pressing Create will do. Create saves the campaign with
 * no plan (call 1), uploads the brief files, then opens the campaign page,
 * which sets it up in Teams and files the brief. "Create and add media now"
 * does the same, then the campaign page opens the plan form for it; otherwise
 * media is added later with Add media on the campaign page. This is the one
 * way to start a campaign while the switch is on.
 */
import { upload } from "@vercel/blob/client"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"

import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useAuthContext } from "@/contexts/AuthContext"
import {
  BRIEF_EXTENSIONS,
  BRIEF_MAX_FILES,
  briefFileProblem,
  campaignChannelName,
  campaignNameProblem,
  HOW_BRIEFED,
  MAX_TEAM,
  parseSetupInput,
} from "@/lib/campaignSetup/validate"
import { getClientDisplayName } from "@/lib/clients/slug"
import { fetchClientsList } from "@/lib/clients/fetchClientsList"
import { melbourneParts } from "@/lib/dates/melbourne"
import { clientFeatureOn } from "@/lib/features/client"

type ClientRow = { id?: number; mbaidentifier?: string | null } & Record<string, unknown>
type ClientFacts = {
  teams: { code: string; linked: boolean; name: string }
  suggested: string[]
  open: { mba: string; name: string; start: string | null; end: string | null; status: string }[]
  staff: { email: string; name: string }[]
  m365On: boolean
}
export type PrefillFields = { campaignName?: string; start?: string; end?: string; budget?: string }
/** What a prefill gives back: fields to fill (only empty ones are filled) and a line to show under the drop zone. */
export type PrefillResult = { fields: PrefillFields; note?: string }

const splitEmails = (s: string) => [...new Set(s.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))]
const SECTION = "space-y-4 rounded-card border border-border bg-card p-4"

export function CreateCampaignScreen(props: {
  /** AVA prefill slot (separate switch, last commit): given the dropped files, returns fields to fill. */
  prefill?: (files: File[], clientId: number | null) => Promise<PrefillResult | null>
}) {
  const router = useRouter()
  const { user } = useAuthContext()
  const me = String(user?.email ?? "").toLowerCase()
  const requestId = useRef<string>(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "")
  const today = melbourneParts(new Date()).ymd

  const [clients, setClients] = useState<ClientRow[]>([])
  const [clientId, setClientId] = useState<string>("")
  const [facts, setFacts] = useState<ClientFacts | null>(null)
  const [nextMba, setNextMba] = useState<string>("")
  const [files, setFiles] = useState<File[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [start, setStart] = useState("")
  const [end, setEnd] = useState("")
  const [lead, setLead] = useState("")
  const [team, setTeam] = useState("")
  const [responseDue, setResponseDue] = useState("")
  const [approvalDue, setApprovalDue] = useState("")
  const [budget, setBudget] = useState("")
  const [howBriefed, setHowBriefed] = useState("")
  const [teamsTick, setTeamsTick] = useState(true)
  const [skipReason, setSkipReason] = useState("")
  const [tasksTick, setTasksTick] = useState(true)
  const [avaFilled, setAvaFilled] = useState<Set<string>>(new Set())
  const [avaNote, setAvaNote] = useState<string | null>(null)
  // AVA answers after a few seconds; what the person typed meanwhile is never overwritten.
  const typed = useRef({ name, start, end, budget })
  typed.current = { name, start, end, budget }
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void fetchClientsList<ClientRow>().then((r) => setClients(r.ok ? r.data : []))
  }, [])
  useEffect(() => {
    if (me && !lead) setLead(me)
    if (me && !team) setTeam(me)
  }, [me, lead, team])

  useEffect(() => {
    setFacts(null)
    setNextMba("")
    if (!clientId) return
    let cancelled = false
    fetch(`/api/campaigns/setup?clientId=${encodeURIComponent(clientId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: ClientFacts | null) => {
        if (cancelled || !b) return
        setFacts(b)
        if (b.teams.code) {
          fetch(`/api/mediaplans/mbanumber?mbaidentifier=${encodeURIComponent(b.teams.code)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((n: { mba_number?: string } | null) => !cancelled && setNextMba(n?.mba_number ?? ""))
            .catch(() => {})
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [clientId])

  const clientOptions = useMemo(
    () =>
      clients
        .filter((c) => typeof c.id === "number" && String(c.mbaidentifier ?? "").trim())
        .map((c) => ({ value: String(c.id), label: getClientDisplayName(c) }))
        .filter((o) => o.label),
    [clients],
  )
  const staffOptions = useMemo(() => (facts?.staff ?? []).map((s) => ({ value: s.email, label: `${s.name} (${s.email})` })), [facts])

  // Why the Teams tick can't be used for this client, or null.
  const teamsBlocked = !clientFeatureOn("m365_campaign_create") || (facts && !facts.m365On)
    ? "Set up in Teams is switched off."
    : facts && !facts.teams.code
      ? "This client has no client code."
      : facts && !facts.teams.linked
        ? `${facts.teams.name || "This client"} isn't linked to its Team yet. Link it on Admin > M365 reconciliation, then use Set up in Teams on the campaign page.`
        : null
  const teamsOn = teamsTick && !teamsBlocked
  const people = splitEmails(team)
  const leadAndTeam = [...new Set([lead.trim().toLowerCase(), ...people].filter(Boolean))]

  const body = {
    requestId: requestId.current,
    clientId: Number(clientId),
    campaignName: name,
    start,
    end,
    accountLead: lead,
    team: leadAndTeam,
    responseDue,
    approvalDue,
    budget: budget.trim() === "" ? null : budget.replace(/[$,\s]/g, ""),
    howBriefed,
    setUpTeams: teamsOn,
    teamsSkippedReason: teamsOn ? "" : skipReason.trim() || (teamsBlocked ?? ""),
    makeTasks: tasksTick,
  }
  const check = parseSetupInput(body, today)
  const channel = name.trim() && nextMba ? campaignChannelName(name.trim(), nextMba) : null

  function addFiles(list: FileList | null) {
    if (!list) return
    const next = [...files]
    for (const f of Array.from(list)) {
      const problem = briefFileProblem(f.name, f.size)
      if (problem) {
        setFileError(problem)
        continue
      }
      if (next.some((x) => x.name === f.name)) continue
      next.push(f)
    }
    if (next.length > BRIEF_MAX_FILES) {
      setFileError(`At most ${BRIEF_MAX_FILES} brief files.`)
      return
    }
    setFileError(null)
    setFiles(next)
    if (props.prefill && next.length > files.length) {
      setAvaNote("AVA is reading the brief…")
      void props.prefill(next, clientId ? Number(clientId) : null).then((r) => {
        setAvaNote(r?.note ?? null)
        if (!r) return
        const p = r.fields
        const now = typed.current
        const filled: string[] = []
        if (p.campaignName && !now.name) (setName(p.campaignName), filled.push("name"))
        if (p.start && !now.start) (setStart(p.start), filled.push("start"))
        if (p.end && !now.end) (setEnd(p.end), filled.push("end"))
        if (p.budget && !now.budget) (setBudget(p.budget), filled.push("budget"))
        if (filled.length) setAvaFilled((prev) => new Set([...prev, ...filled]))
      })
    }
  }

  async function create(addMedia = false) {
    if (!check.ok) return setError(check.error)
    setError(null)
    setBusy("Saving the campaign…")
    const res = await fetch("/api/campaigns/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    const out = ((await res?.json().catch(() => null)) ?? {}) as { error?: string; mba?: string; campaignPageUrl?: string; warnings?: string[] }
    if (!res?.ok || !out.mba || !out.campaignPageUrl) {
      setBusy(null)
      return setError(out.error ?? "The campaign could not be saved. Try again.")
    }
    const failed: string[] = []
    if (files.length) {
      setBusy(`Uploading the brief (${files.length} ${files.length === 1 ? "file" : "files"})…`)
      const added: { pathname: string; name: string }[] = []
      for (const f of files) {
        try {
          const blob = await upload(`campaign-setup/${out.mba}/${f.name}`, f, {
            access: "private",
            handleUploadUrl: "/api/campaigns/setup/brief-upload",
            clientPayload: JSON.stringify({ mba: out.mba, size: f.size }),
          })
          added.push({ pathname: blob.pathname, name: f.name })
        } catch {
          failed.push(f.name)
        }
      }
      if (added.length) {
        const rec = await fetch("/api/campaigns/setup/briefs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mba: out.mba, add: added }) }).catch(() => null)
        // Uploaded but not recorded: the campaign page never sees them, so say so.
        if (!rec?.ok) failed.push(...added.map((a) => a.name))
      }
    }
    const q = new URLSearchParams({ setup: "1" })
    if (addMedia) q.set("next", "plan")
    if (failed.length) q.set("briefFailed", failed.join(", "))
    if (out.warnings?.length) q.set("warn", out.warnings.join(" "))
    router.push(`${out.campaignPageUrl}?${q.toString()}`)
  }

  const filledMark = (k: string) => (avaFilled.has(k) ? <span className="ml-2 text-[12px] font-normal text-tone-attention-fg">Filled by AVA, check it</span> : null)

  return (
    <PageShell>
      <PageHeader
        title="Create campaign"
        lede="Make the campaign the day the brief arrives. AV saves it, sets it up in Teams with its folders, files the brief and makes the tasks. Add the media now, or later from the campaign page."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <section className={SECTION} aria-labelledby="brief-h">
            <h2 id="brief-h" className="text-lg font-medium text-foreground">Brief</h2>
            <label
              className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-card border border-dashed border-border p-4 text-sm text-muted-foreground hover:bg-row-hover"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                addFiles(e.dataTransfer.files)
              }}
            >
              <span className="font-medium text-foreground">Drop the brief here, or choose files</span>
              <span>PDF, Word, Excel, PowerPoint, email or image. Up to {BRIEF_MAX_FILES} files, 25 MB each. Optional.</span>
              <input
                type="file"
                multiple
                className="sr-only"
                accept={BRIEF_EXTENSIONS.map((e) => `.${e}`).join(",")}
                onChange={(e) => addFiles(e.target.files)}
              />
            </label>
            {fileError ? <p className="text-sm text-destructive">{fileError}</p> : null}
            {avaNote ? <p className="text-sm text-muted-foreground" aria-live="polite">{avaNote}</p> : null}
            {files.length ? (
              <ul className="space-y-1 text-sm">
                {files.map((f) => (
                  <li key={f.name} className="flex items-center justify-between gap-2">
                    <span className="truncate">{f.name}</span>
                    <Button variant="ghost" size="sm" onClick={() => setFiles(files.filter((x) => x !== f))}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="how">How briefed</Label>
                <select id="how" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm" value={howBriefed} onChange={(e) => setHowBriefed(e.target.value)}>
                  <option value="">Not said</option>
                  {HOW_BRIEFED.map((h) => (
                    <option key={h} value={h}>
                      {h[0].toUpperCase() + h.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <section className={SECTION} aria-labelledby="campaign-h">
            <h2 id="campaign-h" className="text-lg font-medium text-foreground">Campaign</h2>
            <div className="space-y-1">
              <Label htmlFor="client">Client (required)</Label>
              <Combobox id="client" options={clientOptions} value={clientId} onValueChange={setClientId} placeholder="Pick a client" searchPlaceholder="Search clients" />
            </div>
            {facts?.open.length ? (
              <div className="rounded-card border border-border p-3 text-sm">
                <p className="font-medium text-foreground">More for a campaign this client already has? Add it to that campaign as a new version instead.</p>
                <ul className="mt-1 space-y-1">
                  {facts.open.map((c) => (
                    <li key={c.mba}>
                      <Link className="underline underline-offset-4" href={`/mediaplans/mba/${encodeURIComponent(c.mba)}/edit`}>
                        {c.name} ({c.mba})
                      </Link>{" "}
                      <span className="text-muted-foreground">{[c.status, c.start && c.end ? `${c.start} to ${c.end}` : ""].filter(Boolean).join(", ")}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="name">Campaign name (required){filledMark("name")}</Label>
              <Input id="name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
              {name.trim() && campaignNameProblem(name.trim()) ? <p className="text-sm text-destructive">{campaignNameProblem(name.trim())}</p> : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="start">Start (required){filledMark("start")}</Label>
                <Input id="start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="end">End (required){filledMark("end")}</Label>
                <Input id="end" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="due">Response due to client (required)</Label>
                <Input id="due" type="date" value={responseDue} min={today} onChange={(e) => setResponseDue(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="approval">Client approval needed by</Label>
                <Input id="approval" type="date" value={approvalDue} onChange={(e) => setApprovalDue(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="budget">Budget ex GST{filledMark("budget")}</Label>
                <Input id="budget" inputMode="decimal" placeholder="$" value={budget} onChange={(e) => setBudget(e.target.value)} />
              </div>
            </div>
          </section>

          <section className={SECTION} aria-labelledby="team-h">
            <h2 id="team-h" className="text-lg font-medium text-foreground">Team</h2>
            <div className="space-y-1">
              <Label htmlFor="lead">Account lead (required)</Label>
              {staffOptions.length ? (
                <Combobox id="lead" options={staffOptions} value={lead} onValueChange={setLead} placeholder="Pick the account lead" searchPlaceholder="Search staff" />
              ) : (
                <Input id="lead" value={lead} onChange={(e) => setLead(e.target.value)} placeholder="name@assembledmedia.com.au" />
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="team">Campaign team (Assembled Media addresses, separated by commas; up to {MAX_TEAM} with the account lead)</Label>
              <Input id="team" value={team} list="staff-emails" onChange={(e) => setTeam(e.target.value)} />
              <datalist id="staff-emails">
                {(facts?.staff ?? []).map((s) => (
                  <option key={s.email} value={s.email}>
                    {s.name}
                  </option>
                ))}
              </datalist>
              {facts?.suggested.filter((s) => !people.includes(s)).length ? (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[13px]">
                  <span className="text-muted-foreground">Suggested:</span>
                  {facts.suggested
                    .filter((s) => !people.includes(s))
                    .map((s) => (
                      <Button key={s} type="button" variant="outline" size="sm" onClick={() => setTeam([...people, s].join(", "))}>
                        {s}
                      </Button>
                    ))}
                </div>
              ) : null}
            </div>
          </section>

          <section className={SECTION} aria-labelledby="setup-h">
            <h2 id="setup-h" className="text-lg font-medium text-foreground">Set up</h2>
            {teamsBlocked ? (
              <p className="text-sm text-muted-foreground">Set up in Teams isn&apos;t available here: {teamsBlocked}</p>
            ) : (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={teamsTick} onCheckedChange={(v) => setTeamsTick(v === true)} />
                Set up in Teams (channel, folders, team)
              </label>
            )}
            {!teamsOn ? (
              <div className="space-y-1">
                <Label htmlFor="reason">Why not in Teams? (required)</Label>
                <Textarea id="reason" value={skipReason} maxLength={500} onChange={(e) => setSkipReason(e.target.value)} placeholder={teamsBlocked ?? ""} />
              </div>
            ) : null}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={tasksTick} onCheckedChange={(v) => setTasksTick(v === true)} />
              Make the campaign tasks
            </label>
          </section>
        </div>

        <aside className="h-fit space-y-3 rounded-card border border-border bg-card p-4 text-sm lg:sticky lg:top-4" aria-label="What Create will do">
          <h2 className="text-base font-medium text-foreground">Pressing Create will</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Save the campaign{nextMba ? ` as ${nextMba}` : ""}, status Planned. Media goes in now with the second button, or later with Add media.</li>
            {teamsOn ? (
              <li>
                Make the channel {channel ? <strong>&ldquo;{channel}&rdquo;</strong> : "“Campaign Name - MBA Number”"} in the client&apos;s Team, with the campaign folders inside.
              </li>
            ) : (
              <li>Not set it up in Teams. You can use Set up in Teams later.</li>
            )}
            {files.length ? <li>{teamsOn ? `File the brief (${files.length}) in 01. Brief.` : `Keep the brief (${files.length}) on the campaign until Teams is set up.`}</li> : null}
            <li>
              {teamsOn ? "Add " : "Make "}
              {leadAndTeam.length} {leadAndTeam.length === 1 ? "person" : "people"}
              {teamsOn ? " to the Team, all following the campaign." : " follow the campaign."}
            </li>
            {tasksTick ? <li>Make the campaign tasks, the early ones dated from the response date.</li> : null}
          </ul>
          <p className="text-muted-foreground">Nothing that already exists in Teams is renamed, moved or deleted.</p>
          {error ? <p className="text-destructive">{error}</p> : !check.ok && (name || start || clientId) ? <p className="text-muted-foreground">{check.error}</p> : null}
          <Button className="w-full" variant="action" disabled={Boolean(busy) || !check.ok} onClick={() => void create(false)}>
            {busy ?? "Create campaign"}
          </Button>
          <Button className="w-full" variant="outline" disabled={Boolean(busy) || !check.ok} onClick={() => void create(true)}>
            Create and add media now
          </Button>
        </aside>
      </div>
    </PageShell>
  )
}
