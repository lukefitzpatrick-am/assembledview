"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import { prefillFileProblem } from "@/lib/campaignSetup/avaPrefill"
import { ABN_REGISTER, cleanDetail, DETAIL_FIELDS, DETAIL_LABEL, type DetailKey, type PitchFile, type Suggestion } from "@/lib/clientOnboarding/details"

type Row = Suggestion & { use: boolean; touched?: boolean }
const BY_HAND = "Edited by hand"

/**
 * CC3 (Q541, Q542): AVA fills the client's details from its website, a document or the
 * ABN register. Each row shows where it came from; nothing is saved until a person
 * presses Save these details, which goes through the client PATCH like the edit form.
 */
export function OnboardingDetailsCard({ clientId, fromOpportunity = false, done = false, onSaved }: { clientId: number; fromOpportunity?: boolean; done?: boolean; onSaved: () => void }) {
  const { toast } = useToast()
  // Q689: once item 1.4 (details) is done the card folds to one line until opened.
  const [open, setOpen] = useState(!done)
  const [url, setUrl] = useState("")
  const [abn, setAbn] = useState("")
  const [rows, setRows] = useState<Row[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pitch, setPitch] = useState<PitchFile[] | null>(null)

  const ask = async (what: string, init: RequestInit) => {
    setBusy(what)
    setError(null)
    try {
      const res = await fetch(`/api/clients/${clientId}/details`, { method: "POST", credentials: "include", ...init })
      const json = (await res.json().catch(() => ({}))) as { error?: string; suggestions?: Suggestion[] }
      if (!res.ok) return setError(json.error ?? "AVA could not read that. Fill the details by hand.")
      const found = json.suggestions ?? []
      if (found.length === 0) return setError("AVA found no details there.")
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
  const showPitch = async () => {
    setBusy("pitch_files")
    setError(null)
    try {
      const res = await fetch(`/api/clients/${clientId}/details`, { method: "POST", credentials: "include", ...json({ action: "pitch_files" }) })
      const out = (await res.json().catch(() => ({}))) as { error?: string; files?: PitchFile[] }
      if (!res.ok) return setError(out.error ?? "Could not list the pitch files.")
      setPitch(out.files ?? [])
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

  const chosen = rows.filter((r) => r.use)
  const invalid = chosen.filter((r) => cleanDetail(r.field, r.value) === null)
  const save = async () => {
    setBusy("save")
    setError(null)
    try {
      const body = Object.fromEntries(chosen.map((r) => [r.field, r.field === "payment_days" ? Number(cleanDetail(r.field, r.value)) : cleanDetail(r.field, r.value)]))
      const res = await fetch(`/api/clients/${clientId}`, { method: "PATCH", credentials: "include", ...json(body) })
      const out = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) return setError(out.error ?? "Not saved. Try again.")
      toast({ title: `${chosen.length} details saved` })
      setRows([])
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
            <Button variant="outline" size="sm" disabled={!!busy} onClick={() => void showPitch()}>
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
      {busy && busy !== "save" && busy !== "pitch_files" ? <p role="status" className="text-sm text-muted-foreground">AVA is reading. This can take up to a minute.</p> : null}
      {error ? <p role="alert" className="text-sm text-status-critical-fg">{error}</p> : null}

      {rows.length > 0 ? (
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
                    {r.source === ABN_REGISTER ? "Checked with ABN register" : r.source === BY_HAND ? BY_HAND : `AVA, from ${r.source}`}
                  </span>
                </li>
              )
            })}
          </ul>
          {invalid.length ? <p className="text-sm text-status-critical-fg">Fix or untick: {invalid.map((r) => DETAIL_LABEL[r.field]).join(", ")}.</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={!!busy} onClick={() => setRows([])}>
              Clear
            </Button>
            <Button disabled={!!busy || chosen.length === 0 || invalid.length > 0} onClick={() => void save()}>
              Save these details
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
