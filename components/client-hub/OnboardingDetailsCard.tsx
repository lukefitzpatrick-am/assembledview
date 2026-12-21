"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import { prefillFileProblem } from "@/lib/campaignSetup/avaPrefill"
import { ABN_REGISTER, cleanDetail, DETAIL_FIELDS, DETAIL_LABEL, type DetailKey, type PitchFile, type Suggestion } from "@/lib/clientOnboarding/details"
import { FailureDescription } from "@/components/ui/apiFailureToast"
import { readApiError, type ApiFailure } from "@/lib/http/readApiError"
import { cleanFormExtra, FORM_EXTRA_LABEL, FORM_NAME, FORM_NAME_TITLE, FORM_SOURCE, FORM_EXTRAS, type FormAnswers, type FormExtraKey } from "@/lib/clientOnboarding/formFields"

type Row = Suggestion & { use: boolean; touched?: boolean }
type Extra = { key: FormExtraKey; value: string; use: boolean }
const BY_HAND = "Edited by hand"

/**
 * CC3 (Q541, Q542): AVA fills the client's details from its website, a document or the
 * ABN register. Each row shows where it came from; nothing is saved until a person
 * presses Save these details, which goes through the client PATCH like the edit form.
 * The client information form (Q890 to Q897) downloads here; a returned Word form is read
 * exactly, and its answers with no client column save to the set-up (SQL 0190). An uploaded
 * form is also filed into the client's Teams General > 07. Admin, and a form saved there by
 * hand can be read from there (Q895).
 */
export function OnboardingDetailsCard({
  clientId,
  fromOpportunity = false,
  done = false,
  formAnswers = {},
  onSaved,
}: {
  clientId: number
  fromOpportunity?: boolean
  done?: boolean
  formAnswers?: FormAnswers
  onSaved: () => void
}) {
  const { toast } = useToast()
  // Q689: once item 1.4 (details) is done the card folds to one line until opened.
  const [open, setOpen] = useState(!done)
  const [url, setUrl] = useState("")
  const [abn, setAbn] = useState("")
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pitch, setPitch] = useState<PitchFile[] | null>(null)
  const [saved, setSaved] = useState<{ files: PitchFile[]; folder: string } | null>(null)
  const [filed, setFiled] = useState<string | null>(null)
  const [extras, setExtras] = useState<Extra[]>([])
  const [rejected, setRejected] = useState<string[]>([])
  // A refused save, in the shared plain words with its Ref (ERR1); field messages show under their rows.
  const [failure, setFailure] = useState<ApiFailure | null>(null)

  const ask = async (what: string, init: RequestInit) => {
    setBusy(what)
    setError(null)
    setFiled(null)
    try {
      const res = await fetch(`/api/clients/${clientId}/details`, { method: "POST", credentials: "include", ...init })
      const json = (await res.json().catch(() => ({}))) as {
        error?: string
        suggestions?: Suggestion[]
        form?: { answers: FormAnswers; rejected: string[] }
        filed?: { ok: true; name: string; kept: boolean; folder: string } | { ok: false; error: string }
      }
      if (json.filed)
        setFiled(json.filed.ok ? `${json.filed.kept ? "Already in Teams" : "Filed in Teams"}: ${json.filed.folder} > ${json.filed.name}.` : json.filed.error)
      if (!res.ok) return setError(json.error ?? "AVA could not read that. Fill the details by hand.")
      const found = json.suggestions ?? []
      if (json.form) {
        const answers = json.form.answers
        setExtras(FORM_EXTRAS.flatMap(([k]) => (answers[k] ? [{ key: k, value: answers[k]!, use: true }] : [])))
        setRejected(json.form.rejected.map((k) => (k in DETAIL_LABEL ? DETAIL_LABEL[k as DetailKey] : FORM_EXTRA_LABEL[k as FormExtraKey] ?? k)))
        if (found.length === 0 && Object.keys(answers).length === 0) return setError("The form came back with nothing filled in.")
      } else if (found.length === 0) return setError("AVA found no details there.")
      // A row a person changed stays; the register outranks AVA's reading; otherwise the newest suggestion wins.
      setRows((old) => {
        const next = new Map(old.map((r) => [r.field, r]))
        for (const s of found) {
          const had = next.get(s.field)
          if (had?.touched || (had?.source === ABN_REGISTER && s.source !== ABN_REGISTER)) continue
          next.set(s.field, { ...s, use: true })
        }
        return DETAIL_FIELDS.flatMap(([k]) => (next.has(k) ? [next.get(k)!] : []))
      })
    } catch {
      setError("Not read. Check your connection and try again.")
    } finally {
      setBusy(null)
    }
  }

  // CC4c: the won opportunity's pitch files in New Business, read in place (nothing copied).
  // Q895: the same for forms saved by hand in the client's General > 07. Admin.
  const showFiles = async (action: "pitch_files" | "saved_forms") => {
    setBusy(action)
    setError(null)
    try {
      const res = await fetch(`/api/clients/${clientId}/details`, { method: "POST", credentials: "include", ...json({ action }) })
      const out = (await res.json().catch(() => ({}))) as { error?: string; files?: PitchFile[]; folder?: string }
      if (!res.ok) return setError(out.error ?? "Could not list the files.")
      if (action === "pitch_files") setPitch(out.files ?? [])
      else setSaved({ files: out.files ?? [], folder: out.folder ?? "General > 07. Admin" })
    } catch {
      setError("Not listed. Check your connection and try again.")
    } finally {
      setBusy(null)
    }
  }

  const json = (body: object): RequestInit => ({ headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const pickFile = (file: File | undefined) => {
    if (!file) return
    const problem = prefillFileProblem(file.name, file.size)
    if (problem) return setError(problem)
    const form = new FormData()
    form.append("file", file)
    void ask("file", { body: form })
  }
  const edit = (field: DetailKey, patch: Partial<Row>) =>
    setRows((old) => old.map((r) => (r.field === field ? { ...r, ...patch, ...("value" in patch ? { source: BY_HAND } : {}), touched: true } : r)))

  // Fetched, not a plain link, so a refused download shows its words instead of saving them as a file.
  const download = async () => {
    setBusy("download")
    setFailure(null)
    try {
      const res = await fetch(`/api/clients/${clientId}/details`, { credentials: "include" })
      if (!res.ok) return setFailure(await readApiError(res, `The ${FORM_NAME.toLowerCase()} was not made. Try again.`))
      const name = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1]
      const href = URL.createObjectURL(await res.blob())
      const a = document.createElement("a")
      a.href = href
      a.download = name ? decodeURIComponent(name) : `${FORM_NAME_TITLE}.docx`
      a.click()
      URL.revokeObjectURL(href)
    } catch {
      setError("Not downloaded. Check your connection and try again.")
    } finally {
      setBusy(null)
    }
  }

  const chosen = rows.filter((r) => r.use)
  const invalid = chosen.filter((r) => cleanDetail(r.field, r.value) === null)
  const chosenExtras = extras.filter((x) => x.use)
  const invalidExtras = chosenExtras.filter((x) => cleanFormExtra(x.key, x.value) === null)
  const save = async () => {
    setBusy("save")
    setError(null)
    setFailure(null)
    try {
      if (chosen.length) {
        const body = Object.fromEntries(chosen.map((r) => [r.field, r.field === "payment_days" ? Number(cleanDetail(r.field, r.value)) : cleanDetail(r.field, r.value)]))
        const res = await fetch(`/api/clients/${clientId}`, { method: "PATCH", credentials: "include", ...json(body) })
        if (!res.ok) return setFailure(await readApiError(res, "The client details were not saved. Try again."))
        setRows([])
      }
      if (chosenExtras.length) {
        const answers = Object.fromEntries(chosenExtras.map((x) => [x.key, x.value]))
        const res = await fetch(`/api/clients/${clientId}/onboarding`, { method: "POST", credentials: "include", ...json({ action: "form_answers", answers }) })
        if (!res.ok) {
          const f = await readApiError(res, "The form answers were not saved. Try again.")
          setFailure(chosen.length ? { ...f, message: `The client details saved. ${f.message}` } : f)
          if (chosen.length) onSaved()
          return
        }
        setExtras([])
      }
      toast({ title: `${chosen.length + chosenExtras.length} details saved` })
      setRejected([])
      onSaved()
    } catch {
      setError("Not saved. Check your connection and try again.")
    } finally {
      setBusy(null)
    }
  }

  if (!open)
    return (
      <section className="flex items-center justify-between gap-2 rounded-card border border-border bg-card px-4 py-2.5" aria-label="AVA fills the details">
        <span className="text-sm">
          <span className="font-semibold">Client details</span> <span className="text-muted-foreground">saved: legal name, ABN, address and contact.</span>
        </span>
        <button type="button" className="text-sm font-medium underline" onClick={() => setOpen(true)}>
          Edit
        </button>
      </section>
    )

  return (
    <section className="space-y-3 rounded-card border border-border bg-card p-4" aria-label="AVA fills the details">
      <div>
        <h3 className="text-sm font-semibold">AVA fills the details</h3>
        <p className="text-sm text-muted-foreground">
          Scan the client&apos;s website, drop in a document, or check the ABN. Tick what is right and press Save these details.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border px-3 py-2">
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{FORM_NAME}.</span> Download it with what AV holds filled in and send it to the client yourself. When it
          comes back, drop the Word file in Document below and AV files it in the client&apos;s Teams. If someone saved it in Teams already, look there.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void download()}>
            {busy === "download" ? "Making" : `Download ${FORM_NAME.toLowerCase()}`}
          </Button>
          <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void showFiles("saved_forms")}>
            {busy === "saved_forms" ? "Looking" : "Look in Teams"}
          </Button>
        </div>
      </div>
      {saved ? (
        <div className="space-y-2">
          <Label>Files in Teams: {saved.folder}</Label>
          {saved.files.length === 0 ? <p className="text-sm text-muted-foreground">No files AV can read there.</p> : null}
          {saved.files.length > 0 ? (
            <ul className="divide-y divide-border">
              {saved.files.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="truncate text-sm">{f.name}</span>
                  <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void ask(`saved:${f.id}`, json({ action: "saved_form", itemId: f.id }))}>
                    {busy === `saved:${f.id}` ? "Reading" : "Read"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="details-url">Website</Label>
          <div className="flex gap-2">
            <Input id="details-url" value={url} placeholder="clientsite.com.au" onChange={(e) => setUrl(e.target.value)} />
            <Button variant="outline" disabled={!!busy || !url.trim()} onClick={() => void ask("scan", json({ action: "scan", url }))}>
              {busy === "scan" ? "Scanning" : "Scan"}
            </Button>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="details-abn">ABN</Label>
          <div className="flex gap-2">
            <Input id="details-abn" value={abn} inputMode="numeric" onChange={(e) => setAbn(e.target.value)} />
            <Button variant="outline" disabled={!!busy || !abn.trim()} onClick={() => void ask("abn", json({ action: "abn", abn }))}>
              {busy === "abn" ? "Checking" : "Check"}
            </Button>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="details-file">Document</Label>
          <Input
            id="details-file"
            type="file"
            disabled={!!busy}
            accept=".pdf,.docx,.pptx,.xlsx,.eml,.png,.jpg,.jpeg"
            onChange={(e) => {
              pickFile(e.target.files?.[0])
              e.target.value = ""
            }}
          />
        </div>
      </div>
      {fromOpportunity ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label>Pitch files from New business</Label>
            <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void showFiles("pitch_files")}>
              {busy === "pitch_files" ? "Looking" : pitch ? "Look again" : "Show pitch files"}
            </Button>
          </div>
          {pitch && pitch.length === 0 ? <p className="text-sm text-muted-foreground">No files AVA can read in the opportunity&apos;s folder.</p> : null}
          {pitch && pitch.length > 0 ? (
            <ul className="divide-y divide-border">
              {pitch.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="truncate text-sm">
                    {f.folder ? <span className="text-muted-foreground">{f.folder} / </span> : null}
                    {f.name}
                  </span>
                  <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void ask(`pitch:${f.id}`, json({ action: "pitch_file", itemId: f.id }))}>
                    {busy === `pitch:${f.id}` ? "Reading" : "Read"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {busy && busy !== "save" && busy !== "pitch_files" && busy !== "saved_forms" && busy !== "download" ? <p role="status" className="text-sm text-muted-foreground">AVA is reading. This can take up to a minute.</p> : null}
      {filed ? <p role="status" className="text-sm text-muted-foreground">{filed}</p> : null}
      {error ? <p role="alert" className="text-sm text-status-critical-fg">{error}</p> : null}
      {failure ? (
        <p role="alert" className="text-sm text-status-critical-fg">
          <FailureDescription failure={failure} />
        </p>
      ) : null}
      {Object.keys(formAnswers).length > 0 ? (
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Saved from the form:</span>{" "}
          {FORM_EXTRAS.flatMap(([k, label]) => (formAnswers[k] ? [`${label}: ${formAnswers[k]}`] : [])).join(" · ")}
        </p>
      ) : null}

      {rows.length > 0 || extras.length > 0 ? (
        <div className="space-y-2">
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const wrong = r.use && cleanDetail(r.field, r.value) === null
              return (
                <li key={r.field} className="grid items-center gap-2 py-2 md:grid-cols-[auto_12rem_1fr_14rem]">
                  <Checkbox checked={r.use} onCheckedChange={(v) => edit(r.field, { use: v === true })} aria-label={`Use ${DETAIL_LABEL[r.field]}`} />
                  <span className="text-sm font-medium">{DETAIL_LABEL[r.field]}</span>
                  <Input value={r.value} aria-invalid={wrong} aria-label={DETAIL_LABEL[r.field]} onChange={(e) => edit(r.field, { value: e.target.value })} />
                  <span className="truncate text-xs text-muted-foreground" title={r.source}>
                    {r.source === ABN_REGISTER ? "Checked with ABN register" : r.source === BY_HAND ? BY_HAND : r.source.startsWith(FORM_SOURCE) ? r.source : `AVA, from ${r.source}`}
                  </span>
                  {failure?.fieldErrors[r.field] ? <p className="text-sm text-status-critical-fg md:col-start-3 md:col-span-2">{failure.fieldErrors[r.field]}</p> : null}
                </li>
              )
            })}
          </ul>
          {extras.length > 0 ? (
            <ul className="divide-y divide-border" aria-label={`Other answers from the ${FORM_NAME.toLowerCase()}`}>
              {extras.map((x) => {
                const wrong = x.use && cleanFormExtra(x.key, x.value) === null
                const set = (patch: Partial<Extra>) => setExtras((old) => old.map((o) => (o.key === x.key ? { ...o, ...patch } : o)))
                return (
                  <li key={x.key} className="grid items-center gap-2 py-2 md:grid-cols-[auto_12rem_1fr_14rem]">
                    <Checkbox checked={x.use} onCheckedChange={(v) => set({ use: v === true })} aria-label={`Use ${FORM_EXTRA_LABEL[x.key]}`} />
                    <span className="text-sm font-medium">{FORM_EXTRA_LABEL[x.key]}</span>
                    {x.key === "invoice_notes" ? (
                      <Textarea rows={2} value={x.value} aria-invalid={wrong} aria-label={FORM_EXTRA_LABEL[x.key]} onChange={(e) => set({ value: e.target.value })} />
                    ) : (
                      <Input value={x.value} aria-invalid={wrong} aria-label={FORM_EXTRA_LABEL[x.key]} onChange={(e) => set({ value: e.target.value })} />
                    )}
                    <span className="text-xs text-muted-foreground">{FORM_NAME}, kept with the set-up</span>
                    {failure?.fieldErrors[x.key] ? <p className="text-sm text-status-critical-fg md:col-start-3 md:col-span-2">{failure.fieldErrors[x.key]}</p> : null}
                  </li>
                )
              })}
            </ul>
          ) : null}
          {rejected.length ? <p className="text-sm text-muted-foreground">Not read from the form, type by hand if needed: {rejected.join(", ")}.</p> : null}
          {invalid.length || invalidExtras.length ? (
            <p className="text-sm text-status-critical-fg">
              Fix or untick: {[...invalid.map((r) => DETAIL_LABEL[r.field]), ...invalidExtras.map((x) => FORM_EXTRA_LABEL[x.key])].join(", ")}.
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={!!busy}
              onClick={() => {
                setRows([])
                setExtras([])
                setRejected([])
              }}
            >
              Clear
            </Button>
            <Button disabled={!!busy || chosen.length + chosenExtras.length === 0 || invalid.length + invalidExtras.length > 0} onClick={() => void save()}>
              Save these details
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
