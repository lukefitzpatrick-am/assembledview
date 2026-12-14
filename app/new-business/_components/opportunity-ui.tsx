"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { CSVExportButton } from "@/components/ui/csv-export-button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmptyState } from "@/components/ui/states"
import { StatusPill } from "@/components/ui/status-pill"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { TONE_DOT, type Tone } from "@/lib/design/status"
import {
  OPEN_STAGES,
  SOURCE_LABEL,
  SOURCES,
  STAGE_LABEL,
  STAGES,
  centsToDollarsText,
  isOpen,
  money,
  prospectChannelName,
  STAGE_TONE,
  type OpportunityView,
  type Stage,
} from "@/lib/newBusiness/opportunity"

export type ClientOption = { id: number; name: string }

const NONE = "__none"

async function send(url: string, method: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  return { ok: res.ok, data }
}

/** Create and edit form. NDA is chosen once, at create: it decides the kind of channel. */
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase()

/** channels: names of New Business channels not yet in AV (create only, Q385). */
export function OpportunityForm({ initial, clients, me, channels = [], onDone }: { initial?: OpportunityView; clients: ClientOption[]; me: string; channels?: string[]; onDone: (id: number, note: string | null) => void }) {
  const [f, setF] = useState({
    name: initial?.name ?? "",
    clientId: initial?.clientId ? String(initial.clientId) : NONE,
    stage: (initial?.stage ?? "lead") as Stage,
    ownerEmail: initial?.ownerEmail ?? me,
    value: centsToDollarsText(initial?.valueCents ?? null),
    source: initial?.source ?? NONE,
    nextStep: initial?.nextStep ?? "",
    nextStepDue: initial?.nextStepDue ?? "",
    nda: initial?.nda ?? false,
    notes: initial?.notes ?? "",
    lostReason: initial?.lostReason ?? "",
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const existingChannel = initial ? undefined : channels.find((c) => sameName(c, prospectChannelName(f.name) || f.name))
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = {
      name: f.name,
      clientId: f.clientId === NONE ? null : Number(f.clientId),
      stage: f.stage,
      ownerEmail: f.ownerEmail,
      value: f.value,
      source: f.source === NONE ? null : f.source,
      nextStep: f.nextStep,
      nextStepDue: f.nextStepDue,
      notes: f.notes,
      lostReason: f.stage === "lost" ? f.lostReason : initial?.lostReason ?? "",
      ...(initial ? {} : existingChannel ? { linkExisting: true } : { nda: f.nda }),
    }
    const r = initial ? await send(`/api/new-business/opportunities/${initial.id}`, "PATCH", body) : await send("/api/new-business/opportunities", "POST", body)
    setBusy(false)
    if (!r.ok) return setError(String(r.data.error ?? "Could not save."))
    const teams = r.data.teams as { error?: string } | undefined
    const notes = [teams?.error ? `Saved, but the Teams channel was not made: ${teams.error}` : null, r.data.codexError ? `Saved, but the Codex project was not made: ${String(r.data.codexError)}` : null].filter(Boolean)
    onDone(Number(r.data.id ?? initial?.id), notes.length ? notes.join(" ") : null)
  }

  return (
    <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <Field label="Name" required className="sm:col-span-2" description="The prospect or pitch. It names the Teams channel.">
        <Input value={f.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />
      </Field>
      {existingChannel ? (
        <p role="status" className="rounded-md border p-3 text-sm sm:col-span-2">
          &ldquo;{existingChannel}&rdquo; is already a channel in the New Business Team. Saving links that channel. Nothing new is made in Teams.
        </p>
      ) : null}
      <Field label="Existing client" description="Only when this is new work for a client we have.">
        {(p) => (
          <Select value={f.clientId} onValueChange={(v) => set("clientId", v)}>
            <SelectTrigger {...p}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>None, a new prospect</SelectItem>
              {clients.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label="Stage">
        {(p) => (
          <Select value={f.stage} onValueChange={(v) => set("stage", v as Stage)}>
            <SelectTrigger {...p}><SelectValue /></SelectTrigger>
            <SelectContent>
              {(initial ? STAGES : OPEN_STAGES).map((s) => <SelectItem key={s} value={s}>{STAGE_LABEL[s]}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label="Owner" description="Email of the person leading it.">
        <Input type="email" value={f.ownerEmail} onChange={(e) => set("ownerEmail", e.target.value)} />
      </Field>
      <Field label="Total billing (ex GST)" description="Expected total billing in dollars.">
        <Input inputMode="decimal" value={f.value} onChange={(e) => set("value", e.target.value)} placeholder="0" />
      </Field>
      <Field label="Source">
        {(p) => (
          <Select value={f.source} onValueChange={(v) => set("source", v)}>
            <SelectTrigger {...p}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Not set</SelectItem>
              {SOURCES.map((s) => <SelectItem key={s} value={s}>{SOURCE_LABEL[s]}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </Field>
      <Field label="Next step due">
        <Input type="date" value={f.nextStepDue} onChange={(e) => set("nextStepDue", e.target.value)} />
      </Field>
      <Field label="Next step" className="sm:col-span-2">
        <Input value={f.nextStep} maxLength={300} onChange={(e) => set("nextStep", e.target.value)} />
      </Field>
      {f.stage === "lost" ? (
        <Field label="Why it was lost" required className="sm:col-span-2">
          <Input value={f.lostReason} maxLength={500} onChange={(e) => set("lostReason", e.target.value)} />
        </Field>
      ) : null}
      <Field label="Notes" className="sm:col-span-2">
        <Textarea rows={4} value={f.notes} maxLength={4000} onChange={(e) => set("notes", e.target.value)} />
      </Field>
      {initial || existingChannel ? null : (
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <Checkbox checked={f.nda} onCheckedChange={(v) => set("nda", v === true)} />
          <span>Under NDA. The Teams channel is private to the owner and you, and AV makes no folders in it.</span>
        </label>
      )}
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Create opportunity"}</Button>
      </div>
    </form>
  )
}

export function NewOpportunityButton({ clients, me, channels }: { clients: ClientOption[]; me: string; channels?: string[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>New opportunity</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>New opportunity</DialogTitle>
          <DialogDescription>Saving also makes its channel and pitch folders in the New Business Team, or links the channel if it is already there.</DialogDescription>
        </DialogHeader>
        <OpportunityForm
          clients={clients}
          me={me}
          channels={channels}
          onDone={(id, note) => {
            setOpen(false)
            router.push(`/new-business/opportunities/${id}${note ? `?note=${encodeURIComponent(note)}` : ""}`)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function StageSelect({ o }: { o: OpportunityView }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  return (
    <div>
      <Select
        value={o.stage}
        onValueChange={async (stage) => {
          if (stage === "lost") return router.push(`/new-business/opportunities/${o.id}?lost=1`)
          const r = await send(`/api/new-business/opportunities/${o.id}`, "PATCH", { stage })
          if (!r.ok) setError(String(r.data.error ?? "Could not move it."))
          router.refresh()
        }}
      >
        <SelectTrigger className="h-8" aria-label={`Stage of ${o.name}`}><SelectValue /></SelectTrigger>
        <SelectContent>
          {STAGES.map((s) => <SelectItem key={s} value={s}>{STAGE_LABEL[s]}</SelectItem>)}
        </SelectContent>
      </Select>
      {error ? <p role="alert" className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

const TEAMS_MARK: Record<string, { label: string; tone: Tone }> = {
  ready: { label: "Channel and folders", tone: "outcome" },
  linked: { label: "Channel linked", tone: "outcome" },
  pending: { label: "Channel being set up", tone: "action" },
  failed: { label: "Channel set-up failed", tone: "critical" },
  none: { label: "No channel yet", tone: "attention" },
}

/** Q384: where the pitch's Teams channel stands. Opens the channel when there is one. */
export function TeamsMark({ o }: { o: OpportunityView }) {
  const m = TEAMS_MARK[o.teamsStatus] ?? TEAMS_MARK.none
  const body = (
    <>
      <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${TONE_DOT[m.tone]}`} />
      {m.label}
    </>
  )
  return o.channelWebUrl ? (
    <a href={o.channelWebUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs hover:underline">
      {body}
      <span className="sr-only">(opens Teams)</span>
    </a>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs">{body}</span>
  )
}

type Show = "open" | "won" | "lost" | "all"

/** Opportunities: a board by open stage (move with the stage list on each card) or a table with CSV. */
export function OpportunitiesView({ rows, me }: { rows: OpportunityView[]; me: string }) {
  const [view, setView] = useState("board")
  const [show, setShow] = useState<Show>("open")
  const [whose, setWhose] = useState("everyone")
  const shown = useMemo(
    () =>
      rows.filter(
        (o) =>
          (whose === "everyone" || o.ownerEmail === me) &&
          (show === "all" || (show === "open" ? isOpen(o.stage) : o.stage === show)),
      ),
    [rows, me, show, whose],
  )
  const csv = shown.map((o) => ({
    Name: o.name,
    Client: o.clientName ?? "",
    Stage: STAGE_LABEL[o.stage as Stage] ?? o.stage,
    Owner: o.ownerEmail,
    "Total billing ex GST": o.valueCents === null ? "" : (o.valueCents / 100).toFixed(2),
    Source: o.source ? SOURCE_LABEL[o.source as keyof typeof SOURCE_LABEL] : "",
    "Next step": o.nextStep ?? "",
    "Next step due": o.nextStepDue ?? "",
    NDA: o.nda ? "Yes" : "No",
    "Lost reason": o.lostReason ?? "",
  }))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={view} onValueChange={(v) => v && setView(v)} aria-label="View">
          <SegmentedItem value="board">Board</SegmentedItem>
          <SegmentedItem value="table">Table</SegmentedItem>
        </Segmented>
        <Segmented value={show} onValueChange={(v) => v && setShow(v as Show)} aria-label="Which opportunities">
          <SegmentedItem value="open">Open</SegmentedItem>
          <SegmentedItem value="won">Won</SegmentedItem>
          <SegmentedItem value="lost">Lost</SegmentedItem>
          <SegmentedItem value="all">All</SegmentedItem>
        </Segmented>
        <Segmented value={whose} onValueChange={(v) => v && setWhose(v)} aria-label="Whose">
          <SegmentedItem value="everyone">Everyone</SegmentedItem>
          <SegmentedItem value="mine">Mine</SegmentedItem>
        </Segmented>
        <CSVExportButton data={csv} filename="opportunities" className="ml-auto" />
      </div>

      {shown.length === 0 ? (
        <EmptyState title="No opportunities here" message="Change the filters, or make a new opportunity." />
      ) : view === "board" && show === "open" ? (
        <div className="grid gap-4 md:grid-cols-3">
          {OPEN_STAGES.map((stage) => {
            const col = shown.filter((o) => o.stage === stage)
            return (
              <section key={stage} aria-label={STAGE_LABEL[stage]} className="space-y-3">
                <h2 className="text-sm font-semibold">
                  {STAGE_LABEL[stage]} <span className="font-normal text-muted-foreground">{col.length}, {money(col.reduce((t, o) => t + (o.valueCents ?? 0), 0))}</span>
                </h2>
                {col.map((o) => (
                  <Card key={o.id}>
                    <CardContent className="space-y-2 p-3">
                      <Link href={`/new-business/opportunities/${o.id}`} className="font-medium hover:underline">{o.name}</Link>
                      <p className="text-xs text-muted-foreground">{money(o.valueCents)} · {o.ownerEmail}</p>
                      {o.nextStep ? <p className="text-xs">Next: {o.nextStep}{o.nextStepDue ? ` (${o.nextStepDue})` : ""}</p> : null}
                      <TeamsMark o={o} />
                      <StageSelect o={o} />
                    </CardContent>
                  </Card>
                ))}
              </section>
            )
          })}
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Stage</TableHead>
              <TableHead className="text-right">Total billing</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Next step</TableHead>
              <TableHead>Teams</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((o) => (
              <TableRow key={o.id}>
                <TableCell><Link href={`/new-business/opportunities/${o.id}`} className="hover:underline">{o.name}</Link>{o.clientName ? <span className="block text-xs text-muted-foreground">{o.clientName}</span> : null}</TableCell>
                <TableCell><StatusPill tone={STAGE_TONE[o.stage] ?? "neutral"} label={STAGE_LABEL[o.stage as Stage] ?? o.stage} /></TableCell>
                <TableCell className="text-right tabular-nums">{money(o.valueCents)}</TableCell>
                <TableCell>{o.ownerEmail}</TableCell>
                <TableCell>{o.nextStep ?? ""}{o.nextStepDue ? <span className="block text-xs text-muted-foreground">{o.nextStepDue}</span> : null}</TableCell>
                <TableCell><TeamsMark o={o} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

/** One button on a New Business channel that has no opportunity yet. */
export function LinkChannelButton({ channelId, name }: { channelId: string; name: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={`Link ${name} as an opportunity`}
        onClick={async () => {
          setBusy(true)
          const r = await send("/api/new-business/channels", "POST", { channelId })
          setBusy(false)
          if (!r.ok) return setError(String(r.data.error ?? "Could not link it."))
          router.push(`/new-business/opportunities/${r.data.id}`)
        }}
      >
        Link
      </Button>
      {error ? <span role="alert" className="text-xs text-destructive">{error}</span> : null}
    </span>
  )
}

/** Retry buttons on the opportunity page: the Teams channel, or the Codex project. */
export function RetryButton({ id, what, label }: { id: number; what: "teams" | "codex" | "link"; label: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          const r = await send(`/api/new-business/opportunities/${id}/teams`, "POST", what === "teams" ? {} : { what })
          setBusy(false)
          if (!r.ok) setError(String(r.data.error ?? "It failed again."))
          router.refresh()
        }}
      >
        {busy ? "Working…" : label}
      </Button>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

export function EditOpportunity({ o, clients, me }: { o: OpportunityView; clients: ClientOption[]; me: string }) {
  const router = useRouter()
  return <OpportunityForm initial={o} clients={clients} me={me} onDone={() => router.replace(`/new-business/opportunities/${o.id}`, { scroll: false })} />
}
