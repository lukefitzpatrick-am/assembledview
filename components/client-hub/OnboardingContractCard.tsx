"use client"

import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/components/ui/use-toast"
import type { ContractDefaults, ContractFile, ContractRead } from "@/lib/clientOnboarding/contracts.server"
import { CONTRACT_DOCUMENTS, DOCUMENT_TITLE, type ContractDocument } from "@/lib/clientOnboarding/contracts/documents"
import { CHANNEL_GROUP_LABEL, CHANNEL_MIX, SERVICES, type ChannelGroup, type ServiceKey } from "@/lib/clientOnboarding/contracts/options"
import { formatDateShort } from "@/lib/format/date"

type Row = { channel: string; group: ChannelGroup | null; feePct: string; commissionPct: string }
type RetainerForm = { monthlyFee: string; atRiskPct: string; npsSharePct: string; npsMin: string; kpis: string }
type Form = Omit<
  ContractDefaults,
  "feeRows" | "clientFees" | "clientName" | "paymentDays" | "termYears" | "noticeDays" | "retainer" | "rolloverDays" | "otherTerms"
> & {
  termYears: string
  noticeDays: string
  paymentDays: string
  feeRows: Row[]
  retainerOn: boolean
  retainer: RetainerForm
  rolloverDays: string
  otherTerms: string
}

const groupByLabel = new Map(CHANNEL_MIX.map((c) => [c.label, c.group]))
const numText = (n: number | null | undefined) => (n ? String(n) : "")

const toForm = (d: ContractDefaults): Form => ({
  legalName: d.legalName,
  tradingName: d.tradingName,
  abn: d.abn,
  address: d.address,
  startDate: d.startDate,
  termYears: String(d.termYears),
  noticeDays: String(d.noticeDays),
  paymentDays: numText(d.paymentDays),
  feesOn: d.feesOn,
  feeRows: d.feeRows.map((r) => ({ channel: r.channel, group: groupByLabel.get(r.channel) ?? null, feePct: numText(r.feePct), commissionPct: numText(r.commissionPct) })),
  retainerOn: d.retainer !== null,
  retainer: {
    monthlyFee: numText(d.retainer?.monthlyFee),
    atRiskPct: numText(d.retainer?.atRiskPct),
    npsSharePct: String(d.retainer?.npsSharePct ?? 50),
    npsMin: String(d.retainer?.npsMin ?? 7),
    kpis: (d.retainer?.kpis ?? []).join("\n"),
  },
  auditRights: d.auditRights,
  rollover: d.rollover,
  rolloverDays: String(d.rolloverDays),
  inScope: d.inScope,
  otherTerms: d.otherTerms.join("\n"),
})

const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean)

const KIND_LABEL: Record<ContractFile["kind"], string> = { draft: "Draft", signed: "Signed", override: "Started without signed contract" }

/**
 * CC4 (Q533 to Q537, Q576): the contract step on the Onboarding tab. AVA fills the agreement and the
 * terms (and the letter if ticked) from the client's details and the fee rows; a person downloads and
 * sends them (AV never sends). The signed PDF is uploaded here, or an admin starts without it, with a reason.
 */
export function OnboardingContractCard({ clientId, onChanged }: { clientId: number; onChanged: () => void }) {
  const { toast } = useToast()
  const [read, setRead] = useState<ContractRead | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [withLetter, setWithLetter] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [left, setLeft] = useState<string[] | null>(null)
  const [signed, setSigned] = useState({ document: "agreement" as ContractDocument, signedOn: "", signedBy: "" })
  const [reason, setReason] = useState("")
  const [groupFee, setGroupFee] = useState<Partial<Record<ChannelGroup, { fee: string; com: string }>>>({})

  const load = useCallback(async () => {
    const res = await fetch(`/api/clients/${clientId}/contract`, { credentials: "include", cache: "no-store" }).catch(() => null)
    if (!res?.ok) return setError("Could not load the contract step.")
    const json = (await res.json()) as ContractRead
    setRead(json)
    setForm((f) => f ?? (json.defaults ? toForm(json.defaults) : null))
  }, [clientId])

  useEffect(() => {
    void load()
  }, [load])

  const send = async (init: RequestInit, done: (json: Record<string, unknown>) => void) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/clients/${clientId}/contract`, { method: "POST", credentials: "include", ...init })
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
      if (!res.ok) return setError(typeof json.error === "string" ? json.error : "Not saved. Try again.")
      done(json)
      await load()
      onChanged()
    } catch {
      setError("Not saved. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }
  const post = (body: object, done: (json: Record<string, unknown>) => void) =>
    send({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, done)

  if (!read || !form) return error ? <p role="alert" className="text-sm text-status-critical-fg">{error}</p> : null
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch })
  const setRow = (i: number, patch: Partial<Row>) => set({ feeRows: form.feeRows.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const fees = read.defaults?.clientFees ?? {}
  const files = read.files
  const signedAgreement = files.some((f) => f.document === "agreement" && f.kind === "signed")
  const override = files.find((f) => f.kind === "override")

  const make = () =>
    post(
      {
        action: "draft",
        withAppointment: withLetter,
        input: {
          ...form,
          feeRows: form.feeRows.map((r) => ({ channel: r.channel, feePct: r.feePct, commissionPct: r.commissionPct })),
          retainer: form.retainerOn ? { ...form.retainer, kpis: lines(form.retainer.kpis) } : null,
          otherTerms: lines(form.otherTerms),
        },
      },
      (json) => {
        const made = (json.files as ContractFile[] | undefined) ?? []
        setLeft([...new Set(made.flatMap((f) => f.leftUnfilled))])
        toast({ title: `${made.length} drafts made. Download them below and send them yourself.` })
      },
    )

  const upload = (file: File | undefined) => {
    if (!file) return
    if (file.size > 4 * 1024 * 1024) return setError("The signed copy is over 4 MB. Make a smaller PDF and try again.")
    const body = new FormData()
    body.append("file", file)
    body.append("document", signed.document)
    body.append("signedOn", signed.signedOn)
    body.append("signedBy", signed.signedBy)
    void send({ body }, () => toast({ title: "Signed copy saved" }))
  }

  const field = (id: keyof Form, label: string, hint?: string, type = "text") => (
    <div className="space-y-1">
      <Label htmlFor={`contract-${id}`}>{label}</Label>
      <Input id={`contract-${id}`} type={type} value={String(form[id])} onChange={(e) => set({ [id]: e.target.value } as Partial<Form>)} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )

  const feeRow = (r: Row, i: number) => {
    const onRecord = fees[r.channel]
    const differs = onRecord !== undefined && Number(r.feePct || 0) !== onRecord
    return (
      <li key={i} className="grid items-center gap-2 md:grid-cols-[1fr_8rem_10rem_auto]">
        {r.group ? (
          <span className="text-sm">{r.channel}</span>
        ) : (
          <Input aria-label="Channel" value={r.channel} placeholder="Channel" onChange={(e) => setRow(i, { channel: e.target.value })} />
        )}
        <Input aria-label={`${r.channel} fee %`} inputMode="decimal" value={r.feePct} placeholder="Fee %" onChange={(e) => setRow(i, { feePct: e.target.value })} />
        <Input aria-label={`${r.channel} commission retained %`} inputMode="decimal" value={r.commissionPct} placeholder="Commission retained %" onChange={(e) => setRow(i, { commissionPct: e.target.value })} />
        {r.group ? (
          <span />
        ) : (
          <Button variant="outline" onClick={() => set({ feeRows: form.feeRows.filter((_, j) => j !== i) })}>
            Remove
          </Button>
        )}
        {differs ? <p className="text-xs text-status-attention-fg md:col-span-4">The client record has {onRecord}% for {r.channel}.</p> : null}
      </li>
    )
  }

  const retainerField = (id: keyof RetainerForm, label: string, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`contract-r-${id}`}>{label}</Label>
      <Input id={`contract-r-${id}`} inputMode="decimal" value={form.retainer[id]} onChange={(e) => set({ retainer: { ...form.retainer, [id]: e.target.value } })} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )

  return (
    <section className="space-y-4 rounded-card border border-border bg-card p-4" aria-label="Contract">
      <div>
        <h3 className="text-sm font-semibold">Contract</h3>
        <p className="text-sm text-muted-foreground">
          AVA fills the Media Services Agreement and the Terms and Conditions from these details. AV never sends them: download them and
          send them yourself, then upload the signed copy here.
        </p>
      </div>
      {!read.ready ? <p className="text-sm text-muted-foreground">Contracts need the 0169 database update first.</p> : null}

      <div className="grid gap-3 md:grid-cols-2">
        {field("legalName", "Client legal name")}
        {field("tradingName", "Trading name", "Optional. Shown as T/A after the legal name.")}
        {field("abn", "ABN")}
        {field("address", "Client address")}
        {field("startDate", "Start date", "Default today, please check.", "date")}
        {field("termYears", "Term in years", "Default 3, please check.", "number")}
        {field("noticeDays", "Notice in days", "Default 90, please check.", "number")}
        {field("paymentDays", "Payment days", "From the client record.", "number")}
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox checked={form.feesOn} onCheckedChange={(v) => set({ feesOn: v === true })} />
          Charge fees or retain commission on media
        </label>
        {form.feesOn ? (
          <>
            <p className="text-xs text-muted-foreground">
              The channels come from the app&apos;s channel mix. Give each a fee %, a commission retained %, both, or neither (left out of the
              agreement). Channels with the same rates share one clause.
            </p>
            {(Object.keys(CHANNEL_GROUP_LABEL) as ChannelGroup[]).map((g) => (
              <div key={g} className="space-y-2 rounded-card border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{CHANNEL_GROUP_LABEL[g]}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input aria-label={`${CHANNEL_GROUP_LABEL[g]} fee % for all`} inputMode="decimal" className="w-28" placeholder="Fee %" value={groupFee[g]?.fee ?? ""} onChange={(e) => setGroupFee({ ...groupFee, [g]: { fee: e.target.value, com: groupFee[g]?.com ?? "" } })} />
                    <Input aria-label={`${CHANNEL_GROUP_LABEL[g]} commission % for all`} inputMode="decimal" className="w-36" placeholder="Commission %" value={groupFee[g]?.com ?? ""} onChange={(e) => setGroupFee({ ...groupFee, [g]: { fee: groupFee[g]?.fee ?? "", com: e.target.value } })} />
                    <Button
                      variant="outline"
                      onClick={() =>
                        set({ feeRows: form.feeRows.map((r) => (r.group === g ? { ...r, feePct: groupFee[g]?.fee ?? "", commissionPct: groupFee[g]?.com ?? "" } : r)) })
                      }
                    >
                      Apply to all {CHANNEL_GROUP_LABEL[g]}
                    </Button>
                  </div>
                </div>
                <ul className="space-y-1">{form.feeRows.map((r, i) => (r.group === g ? feeRow(r, i) : null))}</ul>
              </div>
            ))}
            <div className="space-y-2">
              <p className="text-sm font-medium">Other channels</p>
              <ul className="space-y-1">{form.feeRows.map((r, i) => (r.group === null ? feeRow(r, i) : null))}</ul>
              <Button variant="outline" onClick={() => set({ feeRows: [...form.feeRows, { channel: "", group: null, feePct: "", commissionPct: "" }] })}>
                Add a channel
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">No fees and no commission retained: the agreement says so, and the retainer below is the Agency&apos;s whole payment.</p>
        )}
      </div>

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox checked={form.retainerOn} onCheckedChange={(v) => set({ retainerOn: v === true })} />
          Retainer
        </label>
        {form.retainerOn ? (
          <div className="grid gap-3 md:grid-cols-4">
            {retainerField("monthlyFee", "Monthly fee, $ ex GST")}
            {retainerField("atRiskPct", "Performance payment (PRIP), % held at risk", "Blank or 0 for no PRIP.")}
            {Number(form.retainer.atRiskPct) > 0 ? retainerField("npsSharePct", "Share paid on client satisfaction %", "The rest is paid on business objectives.") : null}
            {Number(form.retainer.atRiskPct) > 0 ? retainerField("npsMin", "NPS score needed", "Out of 10.") : null}
            {Number(form.retainer.atRiskPct) > 0 ? (
              <div className="space-y-1 md:col-span-4">
                <Label htmlFor="contract-kpis">Business objectives (optional, one per line)</Label>
                <Textarea id="contract-kpis" rows={3} value={form.retainer.kpis} onChange={(e) => set({ retainer: { ...form.retainer, kpis: e.target.value } })} />
                <p className="text-xs text-muted-foreground">Left blank, the agreement says they are agreed at the briefing before each campaign.</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Services</p>
        <p className="text-xs text-muted-foreground">Ticked services are in the core scope of work. The rest are listed as outside it, needing a separate fee agreed in writing.</p>
        <ul className="grid gap-1 md:grid-cols-2">
          {SERVICES.map((x) => (
            <li key={x.key}>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={form.inScope.includes(x.key)}
                  onCheckedChange={(v) => set({ inScope: v === true ? [...form.inScope.filter((k) => k !== x.key), x.key] : form.inScope.filter((k: ServiceKey) => k !== x.key) })}
                />
                {x.label}
              </label>
            </li>
          ))}
        </ul>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Terms</p>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={form.auditRights} onCheckedChange={(v) => set({ auditRights: v === true })} />
          Client audit rights (the client may inspect our records of fees)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={form.rollover} onCheckedChange={(v) => set({ rollover: v === true })} />
            Rolls over automatically unless notice is given
          </label>
          {form.rollover ? (
            <Input aria-label="Rollover notice in days" inputMode="numeric" className="w-24" value={form.rolloverDays} onChange={(e) => set({ rolloverDays: e.target.value })} />
          ) : null}
          {form.rollover ? <span className="text-sm text-muted-foreground">days notice</span> : null}
        </div>
        <div className="space-y-1">
          <Label htmlFor="contract-other-terms">Other agreed terms (optional, one per line)</Label>
          <Textarea id="contract-other-terms" rows={3} value={form.otherTerms} onChange={(e) => set({ otherTerms: e.target.value })} />
          <p className="text-xs text-muted-foreground">Each line becomes a point under &quot;Other agreed terms&quot; in the fees section. This is your wording: have it checked.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={withLetter} onCheckedChange={(v) => setWithLetter(v === true)} />
          Also make the Letter of Appointment
        </label>
        <Button disabled={busy || !read.ready} onClick={() => void make()}>
          Make the drafts
        </Button>
      </div>
      {left && left.length > 0 ? (
        <p className="text-sm text-status-attention-fg">Still to fill by hand in Word: {left.join(", ")}.</p>
      ) : null}
      {error ? <p role="alert" className="text-sm text-status-critical-fg">{error}</p> : null}

      {files.length > 0 ? (
        <ul className="divide-y divide-border text-sm">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="font-medium">{KIND_LABEL[f.kind]}</span>
                {f.kind === "override" ? (
                  <>: {f.reason} ({f.createdBy}, {formatDateShort(f.createdAt)})</>
                ) : (
                  <>
                    {" "}
                    <a className="underline" href={`/api/clients/${clientId}/contract?file=${f.id}`}>
                      {f.fileName}
                    </a>
                    {f.kind === "signed" ? ` (signed ${formatDateShort(f.signedOn)} by ${f.signedBy})` : ""}
                    {f.leftUnfilled.length ? ` (to fill: ${f.leftUnfilled.join(", ")})` : ""}
                  </>
                )}
              </span>
              <Button variant="outline" disabled={busy} onClick={() => void post({ action: "archive", id: f.id }, () => undefined)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {read.ready ? (
        <div className="grid gap-3 md:grid-cols-4">
          <div className="space-y-1">
            <Label>Signed document</Label>
            <Select value={signed.document} onValueChange={(v) => setSigned({ ...signed, document: v as ContractDocument })}>
              <SelectTrigger aria-label="Signed document">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONTRACT_DOCUMENTS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {DOCUMENT_TITLE[d]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="contract-signed-on">Signed on</Label>
            <Input id="contract-signed-on" type="date" value={signed.signedOn} onChange={(e) => setSigned({ ...signed, signedOn: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="contract-signed-by">Signed by (client)</Label>
            <Input id="contract-signed-by" value={signed.signedBy} onChange={(e) => setSigned({ ...signed, signedBy: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="contract-signed-file">Signed PDF</Label>
            <Input
              id="contract-signed-file"
              type="file"
              accept=".pdf"
              disabled={busy || !signed.signedOn || !signed.signedBy.trim()}
              onChange={(e) => {
                upload(e.target.files?.[0])
                e.target.value = ""
              }}
            />
          </div>
        </div>
      ) : null}

      {read.ready && !signedAgreement && !override ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1 space-y-1">
            <Label htmlFor="contract-override">Start without signed contract (admin)</Label>
            <Input id="contract-override" value={reason} placeholder="Why work starts before it is signed" onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button variant="outline" disabled={busy || !reason.trim()} onClick={() => void post({ action: "override", reason }, () => setReason(""))}>
            Start without signed contract
          </Button>
        </div>
      ) : null}
      {override && !signedAgreement ? (
        <p className="text-sm text-status-attention-fg">Work started without a signed agreement. Upload the signed copy when it arrives.</p>
      ) : null}
    </section>
  )
}
