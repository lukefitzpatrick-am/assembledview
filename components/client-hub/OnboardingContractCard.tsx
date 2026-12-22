"use client"

import { useCallback, useEffect, useMemo, useState } from "react"

import { Button } from "@/components/ui/button"
import { DateInput } from "@/components/ui/date-input"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useToast } from "@/components/ui/use-toast"
import type { ContractDefaults, ContractFile, ContractRead } from "@/lib/clientOnboarding/contracts.server"
import { CONTRACT_DOCUMENTS, DOCUMENT_TITLE, type ContractDocument } from "@/lib/clientOnboarding/contracts/documents"
import type { CommercialTerms } from "@/lib/clientOnboarding/contracts/fill"
import {
  agreementSummary,
  CHANNEL_GROUP_LABEL,
  CHANNEL_MIX,
  SERVICE_ROWS,
  type ChannelGroup,
  type FeeRow,
  type Pricing,
  type ServiceKey,
} from "@/lib/clientOnboarding/contracts/options"
import { formatDateShort } from "@/lib/format/date"

type Media = { inScope: boolean; feePct: string; commission: boolean }
type Custom = { channel: string; feePct: string; commission: boolean }
type RetainerForm = { monthlyFee: string; atRiskPct: string; npsSharePct: string; npsMin: string; kpis: string }
type Form = {
  legalName: string
  tradingName: string
  abn: string
  address: string
  startDate: string
  termYears: string
  noticeDays: string
  paymentDays: string
  pricing: Pricing
  /** One entry per channel mix row, by key. */
  media: Record<string, Media>
  custom: Custom[]
  services: ServiceKey[]
  retainerOn: boolean
  retainer: RetainerForm
  auditRights: boolean
  rollover: boolean
  rolloverDays: string
  otherTerms: string
}

const numText = (n: number | null | undefined) => (n ? String(n) : "")
const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean)
/** "12%" and "12,5" are what people type in a % box. */
const cleanPct = (t: string) => t.replace(/%/g, "").replace(",", ".").trim()
const numOrNull = (t: string) => (cleanPct(t) === "" || !Number.isFinite(Number(cleanPct(t))) ? null : Number(cleanPct(t)))
const GROUPS = Object.keys(CHANNEL_GROUP_LABEL) as ChannelGroup[]

/** Saved or copied media rows onto the full channel mix: a row with a mix key (or a mix label) is that row, anything else is typed. */
function placeRows(rows: FeeRow[]): Pick<Form, "media" | "custom"> {
  const media: Record<string, Media> = Object.fromEntries(CHANNEL_MIX.map((c) => [c.key, { inScope: false, feePct: "", commission: false }]))
  const custom: Custom[] = []
  for (const r of rows) {
    const mix = r.key ? CHANNEL_MIX.find((c) => c.key === r.key) : undefined
    if (mix) media[mix.key] = { inScope: true, feePct: numText(r.feePct), commission: r.commission }
    else custom.push({ channel: r.channel, feePct: numText(r.feePct), commission: r.commission })
  }
  return { media, custom }
}

const retainerForm = (r: ContractDefaults["retainer"]): RetainerForm => ({
  monthlyFee: numText(r?.monthlyFee),
  atRiskPct: numText(r?.atRiskPct),
  npsSharePct: String(r?.npsSharePct ?? 50),
  npsMin: String(r?.npsMin ?? 7),
  kpis: (r?.kpis ?? []).join("\n"),
})

const toForm = (d: ContractDefaults): Form => ({
  legalName: d.legalName,
  tradingName: d.tradingName,
  abn: d.abn,
  address: d.address,
  startDate: d.startDate,
  termYears: String(d.termYears),
  noticeDays: String(d.noticeDays),
  paymentDays: numText(d.paymentDays),
  pricing: d.pricing,
  ...placeRows(d.feeRows),
  services: [],
  retainerOn: d.retainer !== null,
  retainer: retainerForm(d.retainer),
  auditRights: d.auditRights,
  rollover: d.rollover,
  rolloverDays: String(d.rolloverDays),
  otherTerms: d.otherTerms.join("\n"),
})

/** The in-scope media rows as the route and the panel take them. */
function feeRowsOf(form: Form): FeeRow[] {
  const mix = CHANNEL_MIX.flatMap((c) => {
    const m = form.media[c.key]
    return m?.inScope ? [{ channel: c.label, key: c.key, feePct: numOrNull(m.feePct), commission: m.commission }] : []
  })
  const typed = form.custom.filter((c) => c.channel.trim()).map((c) => ({ channel: c.channel.trim(), key: null, feePct: numOrNull(c.feePct), commission: c.commission }))
  return [...mix, ...typed]
}

/** Q688 deal types. Picking one sets how the agency is paid; rates are left for the person to fill. */
const DEAL_TYPES = [
  { key: "fees", label: "Activation fee on media", pricing: "fees", retainer: false },
  { key: "retainer_fees", label: "Retainer plus fees", pricing: "fees", retainer: true },
  { key: "retainer_only", label: "Retainer only", pricing: "retainer_only", retainer: true },
  { key: "fixed_cost", label: "Fixed cost", pricing: "fixed_cost", retainer: false },
] as const
const dealTypeOf = (f: Form) => (f.pricing === "fees" ? (f.retainerOn ? "retainer_fees" : "fees") : f.pricing)

const KIND_LABEL: Record<ContractFile["kind"], string> = { draft: "Draft", signed: "Signed", override: "Started without signed contract" }

/**
 * CC4, CC4b and CC4d (Q533 to Q537, Q576, Q683 to Q689): the contract step on the Onboarding tab. The form is
 * on the left and the agreement in plain words on the right, updating as you go (option 3). One scope table:
 * each ticked row is in scope; media rows take an activation fee % and a commission retained tick (Q684);
 * rows not in scope stay in place, greyed (Q687). AVA fills the agreement and the terms (and the letter if
 * ticked); a person downloads and sends them (AV never sends). The signed PDF is uploaded here, or an admin
 * starts without it, with a reason.
 */
export function OnboardingContractCard({ clientId, onChanged }: { clientId: number; onChanged: () => void }) {
  const { toast } = useToast()
  const [read, setRead] = useState<ContractRead | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [withLetter, setWithLetter] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [left, setLeft] = useState<string[] | null>(null)
  const [signed, setSigned] = useState({ document: "agreement" as ContractDocument, signedOn: "", signedBy: "", endDate: "", noticeDays: "" })
  const [reason, setReason] = useState("")
  const [editParties, setEditParties] = useState(false)
  const [groupSet, setGroupSet] = useState<{ group: ChannelGroup; fee: string; commission: boolean } | null>(null)
  const [copyList, setCopyList] = useState<{ clientId: number; name: string }[] | null>(null)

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

  const feeRows = useMemo(() => (form ? feeRowsOf(form) : []), [form])
  const summary = useMemo(
    () =>
      form
        ? agreementSummary({
            legalName: form.legalName,
            abn: form.abn,
            address: form.address,
            startDate: form.startDate,
            termYears: numOrNull(form.termYears),
            noticeDays: numOrNull(form.noticeDays),
            paymentDays: numOrNull(form.paymentDays),
            pricing: form.pricing,
            feeRows,
            services: form.services,
            retainer: form.retainerOn && numOrNull(form.retainer.monthlyFee)
              ? {
                  monthlyFee: Number(form.retainer.monthlyFee),
                  atRiskPct: numOrNull(form.retainer.atRiskPct),
                  npsSharePct: numOrNull(form.retainer.npsSharePct) ?? 50,
                  npsMin: numOrNull(form.retainer.npsMin) ?? 7,
                  kpis: lines(form.retainer.kpis),
                }
              : null,
            auditRights: form.auditRights,
            rollover: form.rollover,
            rolloverDays: numOrNull(form.rolloverDays),
            otherTerms: lines(form.otherTerms),
          })
        : null,
    [form, feeRows],
  )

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

  if (!read || !form || !summary) return error ? <p role="alert" className="text-sm text-status-critical-fg">{error}</p> : null
  // Functional updates, so an answer that lands later (Copy from a client) never undoes typing in between.
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f))
  const setMedia = (key: string, patch: Partial<Media>) => setForm((f) => (f ? { ...f, media: { ...f.media, [key]: { ...f.media[key], ...patch } } } : f))
  const setCustom = (i: number, patch: Partial<Custom>) => setForm((f) => (f ? { ...f, custom: f.custom.map((c, j) => (j === i ? { ...c, ...patch } : c)) } : f))
  const fees = read.defaults?.clientFees ?? {}
  const files = read.files
  const signedAgreement = files.some((f) => f.document === "agreement" && f.kind === "signed")
  const override = files.find((f) => f.kind === "override")
  const showRates = form.pricing === "fees"
  const partiesDone = Boolean(form.legalName.trim() && form.abn.trim() && form.address.trim() && form.paymentDays.trim())

  const pickDeal = (key: string) => {
    const d = DEAL_TYPES.find((x) => x.key === key)
    // Fixed cost shows no fees, so the fee audit clause is off unless ticked back on (Q720 rec).
    if (d) set({ pricing: d.pricing, retainerOn: d.retainer, ...(d.pricing === "fixed_cost" ? { auditRights: false } : {}) })
  }

  const openCopy = async () => {
    if (copyList) return
    const res = await fetch(`/api/clients/${clientId}/contract?copy=list`, { credentials: "include", cache: "no-store" }).catch(() => null)
    setCopyList(res?.ok ? (((await res.json()) as { clients: { clientId: number; name: string }[] }).clients ?? []) : [])
  }
  const copyFrom = async (from: string) => {
    setError(null)
    const res = await fetch(`/api/clients/${clientId}/contract?copy=${encodeURIComponent(from)}`, { credentials: "include", cache: "no-store" }).catch(() => null)
    const json = (await res?.json().catch(() => ({}))) as { terms?: CommercialTerms; error?: string } | undefined
    if (!res?.ok || !json?.terms) return setError(json?.error ?? "Could not copy that client's terms.")
    const t = json.terms
    set({
      pricing: t.pricing,
      ...placeRows(t.feeRows),
      services: t.services,
      retainerOn: t.retainer !== null,
      retainer: retainerForm(t.retainer),
      auditRights: t.auditRights,
      rollover: t.rollover,
      rolloverDays: String(t.rolloverDays),
      otherTerms: t.otherTerms.join("\n"),
    })
    toast({ title: "Terms copied. Parties and dates are this client's own: check them." })
  }

  const make = () =>
    post(
      {
        action: "draft",
        withAppointment: withLetter,
        input: {
          legalName: form.legalName,
          tradingName: form.tradingName,
          abn: form.abn,
          address: form.address,
          startDate: form.startDate,
          termYears: form.termYears,
          noticeDays: form.noticeDays,
          paymentDays: form.paymentDays,
          pricing: form.pricing,
          // The typed text goes as typed (less % and a decimal comma), so the route refuses a fee it cannot read instead of dropping it.
          feeRows: [
            ...CHANNEL_MIX.flatMap((c) => (form.media[c.key]?.inScope ? [{ channel: c.label, key: c.key, feePct: cleanPct(form.media[c.key].feePct), commission: form.media[c.key].commission }] : [])),
            ...form.custom.filter((c) => c.channel.trim()).map((c) => ({ channel: c.channel.trim(), key: null, feePct: cleanPct(c.feePct), commission: c.commission })),
          ],
          services: form.services,
          retainer: form.retainerOn ? { ...form.retainer, kpis: lines(form.retainer.kpis) } : null,
          auditRights: form.auditRights,
          rollover: form.rollover,
          rolloverDays: form.rolloverDays,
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
    if (signed.document === "agreement" && signed.endDate) {
      body.append("endDate", signed.endDate)
      body.append("noticeDays", signed.noticeDays)
    }
    void send({ body }, () => toast({ title: "Signed copy saved" }))
  }

  const field = (id: "legalName" | "tradingName" | "abn" | "address" | "startDate" | "termYears" | "noticeDays" | "paymentDays", label: string, hint?: string, type = "text") => (
    <div className="space-y-1">
      <Label htmlFor={`contract-${id}`}>{label}</Label>
      <Input id={`contract-${id}`} type={type} value={form[id]} onChange={(e) => set({ [id]: e.target.value } as Partial<Form>)} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )

  const retainerField = (id: keyof RetainerForm, label: string, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`contract-r-${id}`}>{label}</Label>
      <Input id={`contract-r-${id}`} inputMode="decimal" value={form.retainer[id]} onChange={(e) => set({ retainer: { ...form.retainer, [id]: e.target.value } })} />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )

  /** Activation fee and commission retained cells, for a ticked media row only (Q684). */
  const rateCells = (name: string, fee: string, commission: boolean, onFee: (v: string) => void, onCommission: (v: boolean) => void, onRecord?: number) =>
    showRates ? (
      <>
        <td className="py-1 pr-3">
          <Input aria-label={`${name} activation fee %`} inputMode="decimal" className="h-8 w-20" placeholder="%" value={fee} onChange={(e) => onFee(e.target.value)} />
          {onRecord !== undefined && Number(fee || 0) !== onRecord ? <p className="text-xs text-status-attention-fg">Client record: {onRecord}%</p> : null}
        </td>
        <td className="py-1">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={commission} onCheckedChange={(v) => onCommission(v === true)} aria-label={`${name} commission retained`} />
            Commission retained
          </label>
        </td>
      </>
    ) : (
      <td colSpan={2} />
    )

  const groupRows = (g: ChannelGroup) => {
    const rows = CHANNEL_MIX.filter((c) => c.group === g)
    const ticked = rows.filter((c) => form.media[c.key]?.inScope)
    const all = ticked.length === rows.length
    return (
      <tbody key={g}>
        <tr className="border-b border-border bg-muted/50">
          <td className="py-1.5 pl-2">
            <Checkbox
              checked={all ? true : ticked.length ? "indeterminate" : false}
              aria-label={`All ${CHANNEL_GROUP_LABEL[g]} media in scope`}
              onCheckedChange={() => set({ media: { ...form.media, ...Object.fromEntries(rows.map((c) => [c.key, { ...form.media[c.key], inScope: !all }])) } })}
            />
          </td>
          <td colSpan={3} className="py-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">
                {CHANNEL_GROUP_LABEL[g]} media <span className="font-normal text-muted-foreground">{ticked.length} of {rows.length} in scope</span>
              </span>
              {showRates && ticked.length > 0 ? (
                groupSet?.group === g ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <Input aria-label={`Activation fee % for every ticked ${CHANNEL_GROUP_LABEL[g]} row`} inputMode="decimal" className="h-8 w-20" placeholder="%" value={groupSet.fee} onChange={(e) => setGroupSet({ ...groupSet, fee: e.target.value })} />
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox checked={groupSet.commission} onCheckedChange={(v) => setGroupSet({ ...groupSet, commission: v === true })} />
                      Commission retained
                    </label>
                    <Button
                      size="sm"
                      onClick={() => {
                        set({ media: { ...form.media, ...Object.fromEntries(ticked.map((c) => [c.key, { ...form.media[c.key], feePct: groupSet.fee, commission: groupSet.commission }])) } })
                        setGroupSet(null)
                      }}
                    >
                      Apply to {ticked.length} ticked
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setGroupSet(null)}>
                      Cancel
                    </Button>
                  </span>
                ) : (
                  <button type="button" className="text-sm font-medium underline" onClick={() => setGroupSet({ group: g, fee: "", commission: false })}>
                    Set rates for all ticked
                  </button>
                )
              ) : null}
            </div>
          </td>
        </tr>
        {rows.map((c) => {
          const m = form.media[c.key]
          return (
            <tr key={c.key} className={`border-b border-border ${m.inScope ? "" : "text-muted-foreground"}`}>
              <td className="py-1 pl-2">
                <Checkbox checked={m.inScope} onCheckedChange={(v) => setMedia(c.key, { inScope: v === true })} aria-label={`${c.label} in scope`} />
              </td>
              <td className="py-1 pr-3 text-sm">{c.label}</td>
              {m.inScope ? (
                rateCells(c.label, m.feePct, m.commission, (v) => setMedia(c.key, { feePct: v }), (v) => setMedia(c.key, { commission: v }), fees[c.label])
              ) : (
                <td colSpan={2} className="py-1 text-xs">Not in scope</td>
              )}
            </tr>
          )
        })}
      </tbody>
    )
  }

  return (
    <section className="space-y-4 rounded-card border border-border bg-card p-4" aria-label="Contract">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Contract</h3>
          <p className="text-sm text-muted-foreground">AVA fills the Media Services Agreement and the Terms and Conditions. AV never sends them: download and send them yourself, then upload the signed copy here.</p>
        </div>
      </div>
      {!read.ready ? <p className="text-sm text-muted-foreground">Contracts need the 0169 database update first.</p> : null}
      {read.term ? (
        <p
          className={read.term.due ? "rounded-card bg-tone-attention-bg px-3 py-2 text-sm text-tone-attention-fg" : "text-sm text-muted-foreground"}
          role={read.term.due ? "status" : undefined}
        >
          {read.term.due ? "Ending soon. " : ""}
          {read.term.rolledOver ? "Rolled over: the current term" : "The term"} ends {formatDateShort(read.term.endDate)}.
          {read.term.decideBy ? ` To end or change it, give written notice by ${formatDateShort(read.term.decideBy)}.` : ""}
        </p>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-medium">How {read.defaults?.clientName || "the client"} pays us</p>
            <div className="flex flex-wrap items-center gap-3">
              <Segmented value={dealTypeOf(form)} onValueChange={(v) => v && pickDeal(v)} aria-label="Deal type">
                {DEAL_TYPES.map((d) => (
                  <SegmentedItem key={d.key} value={d.key}>
                    {d.label}
                  </SegmentedItem>
                ))}
              </Segmented>
              <Select value="" onOpenChange={(o) => o && void openCopy()} onValueChange={(v) => void copyFrom(v)}>
                <SelectTrigger className="h-8 w-56" aria-label="Copy terms from another client">
                  <SelectValue placeholder="Copy from a client" />
                </SelectTrigger>
                <SelectContent>
                  {copyList === null ? (
                    <SelectItem value="loading" disabled>
                      Loading
                    </SelectItem>
                  ) : copyList.length === 0 ? (
                    <SelectItem value="none" disabled>
                      No other client has a draft agreement
                    </SelectItem>
                  ) : (
                    copyList.map((c) => (
                      <SelectItem key={c.clientId} value={String(c.clientId)}>
                        {c.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>
            {form.pricing === "fixed_cost" ? (
              <p className="text-xs text-muted-foreground">The client pays what is on each approved media plan, as a line marked Fixed cost media is billed. The agreement shows no fee or commission.</p>
            ) : form.pricing === "retainer_only" ? (
              <p className="text-xs text-muted-foreground">No activation fee and no commission retained: the retainer below is the Agency&apos;s whole payment.</p>
            ) : null}
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Parties and dates</p>
              {partiesDone ? (
                <button type="button" className="text-sm font-medium underline" onClick={() => setEditParties(!editParties)}>
                  {editParties ? "Done" : "Edit"}
                </button>
              ) : null}
            </div>
            {partiesDone && !editParties ? (
              <p className="text-sm text-muted-foreground">
                {[form.legalName, form.tradingName ? `T/A ${form.tradingName}` : "", `ABN ${form.abn}`, form.address, `from ${formatDateShort(form.startDate)} for ${form.termYears} years`, `${form.noticeDays} days notice`, `paid in ${form.paymentDays} days`].filter(Boolean).join(" · ")}
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-3">
                {field("legalName", "Client legal name")}
                {field("tradingName", "Trading name", "Optional. Shown as T/A after the legal name.")}
                {field("abn", "ABN")}
                <div className="md:col-span-2">{field("address", "Client address")}</div>
                {field("paymentDays", "Payment days", "From the client record.", "number")}
                {field("startDate", "Start date", "Default today, please check.", "date")}
                {field("termYears", "Term in years", "Default 3, please check.", "number")}
                {field("noticeDays", "Notice in days", "Default 90, please check.", "number")}
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-sm font-medium">Scope and fees</p>
            <p className="text-xs text-muted-foreground">
              Tick what is in the scope of work. {showRates ? "Media rows take an activation fee %, commission retained, or both; rows with the same rates share one clause. " : ""}
              Unticked rows are listed in the agreement as outside the scope.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="w-12 py-1.5 pl-2 font-medium">In scope</th>
                    <th className="py-1.5 font-medium">Channel or service</th>
                    <th className="w-28 py-1.5 font-medium">{showRates ? "Activation fee %" : ""}</th>
                    <th className="w-48 py-1.5 font-medium">{showRates ? "Commission retained" : ""}</th>
                  </tr>
                </thead>
                {GROUPS.map(groupRows)}
                <tbody>
                  {form.custom.length ? (
                    <tr className="border-b border-border bg-muted/50">
                      <td />
                      <td colSpan={3} className="py-1.5 text-sm font-semibold">
                        Other media
                      </td>
                    </tr>
                  ) : null}
                  {form.custom.map((c, i) => (
                    <tr key={i} className="border-b border-border">
                      <td className="py-1 pl-2">
                        <Button size="sm" variant="ghost" aria-label="Remove this row" onClick={() => set({ custom: form.custom.filter((_, j) => j !== i) })}>
                          Remove
                        </Button>
                      </td>
                      <td className="py-1 pr-3">
                        <Input aria-label="Channel" className="h-8" value={c.channel} placeholder="Channel" onChange={(e) => setCustom(i, { channel: e.target.value })} />
                      </td>
                      {rateCells(c.channel || "Typed channel", c.feePct, c.commission, (v) => setCustom(i, { feePct: v }), (v) => setCustom(i, { commission: v }))}
                    </tr>
                  ))}
                  <tr className="border-b border-border bg-muted/50">
                    <td className="py-1.5 pl-2" />
                    <td colSpan={3} className="py-1.5 text-sm font-semibold">
                      Services (no media fee) <span className="font-normal text-muted-foreground">{form.services.length} of {SERVICE_ROWS.length} in scope</span>
                    </td>
                  </tr>
                  {SERVICE_ROWS.map((x) => {
                    const on = form.services.includes(x.key)
                    return (
                      <tr key={x.key} className={`border-b border-border ${on ? "" : "text-muted-foreground"}`}>
                        <td className="py-1 pl-2">
                          <Checkbox
                            checked={on}
                            aria-label={`${x.label} in scope`}
                            onCheckedChange={(v) => set({ services: v === true ? [...form.services.filter((k) => k !== x.key), x.key] : form.services.filter((k) => k !== x.key) })}
                          />
                        </td>
                        <td className="py-1 pr-3 text-sm">{x.label}</td>
                        <td colSpan={2} className="py-1 text-xs">{on ? "In the scope of work. No media fee." : "Not in scope"}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Button variant="outline" size="sm" onClick={() => set({ custom: [...form.custom, { channel: "", feePct: "", commission: false }] })}>
              Add a channel
            </Button>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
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

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-sm font-medium">Terms</p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={form.auditRights} onCheckedChange={(v) => set({ auditRights: v === true })} />
                Client audit rights
              </label>
              <span className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={form.rollover} onCheckedChange={(v) => set({ rollover: v === true })} />
                  Rolls over automatically, notice
                </label>
                {form.rollover ? (
                  <>
                    <Input aria-label="Rollover notice in days" inputMode="numeric" className="h-8 w-20" value={form.rolloverDays} onChange={(e) => set({ rolloverDays: e.target.value })} />
                    <span className="text-sm text-muted-foreground">days</span>
                  </>
                ) : null}
              </span>
            </div>
            <div className="space-y-1">
              <Label htmlFor="contract-other-terms">Other agreed terms (optional, one per line)</Label>
              <Textarea id="contract-other-terms" rows={3} value={form.otherTerms} onChange={(e) => set({ otherTerms: e.target.value })} />
              <p className="text-xs text-muted-foreground">Each line becomes a point under &quot;Other agreed terms&quot;. This is your wording: have it checked.</p>
            </div>
          </div>
        </div>

        <aside className="space-y-3 rounded-card border-2 border-primary p-4 lg:sticky lg:top-4" aria-label="The agreement will say">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">The agreement will say</p>
          {summary.parts.map((p) => (
            <p key={p.title} className="text-sm">
              <span className="font-semibold">{p.title}.</span> {p.text}
            </p>
          ))}
          {summary.missing.length ? (
            <p className="rounded-card bg-status-attention-bg p-2 text-sm text-status-attention-fg">Still to fill: {summary.missing.join(", ")}.</p>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={withLetter} onCheckedChange={(v) => setWithLetter(v === true)} />
            Also make the Letter of Appointment
          </label>
          <Button disabled={busy || !read.ready} onClick={() => void make()}>
            Make the draft agreement
          </Button>
          <p className="text-xs text-muted-foreground">Word files. AV never sends them.</p>
          {left && left.length > 0 ? <p className="text-sm text-status-attention-fg">Still to fill by hand in Word: {left.join(", ")}.</p> : null}
          {error ? (
            <p role="alert" className="text-sm text-status-critical-fg">
              {error}
            </p>
          ) : null}
        </aside>
      </div>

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
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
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
            <DateInput id="contract-signed-on" value={signed.signedOn} onValueChange={(v) => setSigned({ ...signed, signedOn: v })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="contract-signed-by">Signed by (client)</Label>
            <Input id="contract-signed-by" value={signed.signedBy} onChange={(e) => setSigned({ ...signed, signedBy: e.target.value })} />
          </div>
          {signed.document === "agreement" ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="contract-signed-end">Term ends (optional)</Label>
                <DateInput id="contract-signed-end" value={signed.endDate} onValueChange={(v) => setSigned({ ...signed, endDate: v })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="contract-signed-notice">Notice days (optional)</Label>
                <Input
                  id="contract-signed-notice"
                  type="number"
                  min={1}
                  max={365}
                  value={signed.noticeDays}
                  disabled={!signed.endDate}
                  onChange={(e) => setSigned({ ...signed, noticeDays: e.target.value })}
                />
              </div>
            </>
          ) : null}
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
