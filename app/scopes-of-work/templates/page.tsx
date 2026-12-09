"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, Plus, Trash2 } from "lucide-react"
import { PageHeader } from "@/components/layout/PageHeader"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { toast } from "@/components/ui/use-toast"
import { formatDateLong } from "@/lib/format/date"
import { SCOPE_TEXT_SECTIONS } from "@/lib/scopes/scopeForm"
import {
  BILL_SHAPES,
  SCOPE_TYPES,
  type ScopeType,
  type StoredScopeTemplate,
  type TemplateTextKey,
} from "@/lib/scopes/scopeTemplates"

const SECTIONS: Array<{ key: TemplateTextKey; label: string }> = [
  ...SCOPE_TEXT_SECTIONS,
  { key: "payment_terms_and_conditions", label: "Payment terms and conditions" },
]

type History = Array<{ id: number; approved: boolean; created_at: string; created_by: string | null }>

/** Scope templates: one per type, any admin edits (Q218). Every save is kept. */
export default function ScopeTemplatesPage() {
  const router = useRouter()
  const [templates, setTemplates] = useState<StoredScopeTemplate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [type, setType] = useState<ScopeType>("seo")
  // Edits per type, so switching type never loses unsaved work.
  const [drafts, setDrafts] = useState<Partial<Record<ScopeType, StoredScopeTemplate>>>({})
  const [history, setHistory] = useState<History>([])
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/scopes-of-work/templates")
      if (!res.ok) throw new Error("Could not load templates")
      setTemplates((await res.json()).templates)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const draft = drafts[type] ?? templates?.find((t) => t.scope_type === type) ?? null

  useEffect(() => {
    let cancelled = false
    setHistory([])
    fetch(`/api/scopes-of-work/templates/${type}`)
      .then((r) => (r.ok ? r.json() : { history: [] }))
      .then((d) => !cancelled && setHistory(Array.isArray(d.history) ? d.history : []))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [templates, type])

  const update = (fn: (d: StoredScopeTemplate) => StoredScopeTemplate) => {
    if (draft) setDrafts((all) => ({ ...all, [type]: fn(draft) }))
  }
  const set = <K extends keyof StoredScopeTemplate>(k: K, v: StoredScopeTemplate[K]) => update((d) => ({ ...d, [k]: v }))
  const setText = (field: "sections" | "guidance", k: TemplateTextKey, v: string) =>
    update((d) => ({ ...d, [field]: { ...d[field], [k]: v } }))

  async function save() {
    if (!draft) return
    setSaving(true)
    try {
      const res = await fetch(`/api/scopes-of-work/templates/${type}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template: draft, approved: draft.approved }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || "Could not save")
      toast({ title: "Template saved", description: "The earlier version is kept in the history." })
      setDrafts((all) => {
        const next = { ...all }
        delete next[type]
        return next
      })
      await load()
    } catch (e) {
      toast({ title: "Not saved", description: e instanceof Error ? e.message : String(e), variant: "destructive" })
    } finally {
      setSaving(false)
    }
  }

  if (error) return <div className="px-4 py-6 md:px-6"><ErrorState title="Unable to load templates" message={error} /></div>
  if (!templates || !draft) return <div className="px-4 py-6 md:px-6"><LoadingState rows={8} /></div>

  return (
    <div className="w-full space-y-6 px-4 py-6 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PageHeader title="Scope templates" />
        <Button variant="outline" onClick={() => router.push("/scopes-of-work")}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Scopes of work
        </Button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Scope type">
        {SCOPE_TYPES.map((t) => (
          <Button key={t.key} size="sm" variant={t.key === type ? "default" : "outline"} aria-pressed={t.key === type} onClick={() => setType(t.key)}>
            {t.label}
            {drafts[t.key] ? " (unsaved)" : ""}
          </Button>
        ))}
      </div>

      <Card className="rounded-card border border-border shadow-e1">
        <CardHeader>
          <CardTitle className="text-base">About this type</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1 md:col-span-3">
            <Label htmlFor="tpl-description">Description</Label>
            <Textarea id="tpl-description" value={draft.description} onChange={(e) => set("description", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tpl-bill-shape">How it bills</Label>
            <Combobox
              id="tpl-bill-shape"
              value={draft.bill_shape}
              onValueChange={(v) => set("bill_shape", v as StoredScopeTemplate["bill_shape"])}
              placeholder="Select"
              searchPlaceholder="Search..."
              options={BILL_SHAPES.map((s) => ({ value: s.key, label: s.label }))}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tpl-months">Usual length (months, 0 for none)</Label>
            <Input id="tpl-months" type="number" min={0} max={60} value={draft.default_months} onChange={(e) => set("default_months", Number(e.target.value) || 0)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="tpl-valued">Valued at, ex GST (complimentary only)</Label>
            <Input id="tpl-valued" type="number" min={0} step="0.01" value={draft.valued_at} onChange={(e) => set("valued_at", Number(e.target.value) || 0)} />
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-card border border-border shadow-e1">
        <CardHeader>
          <CardTitle className="text-base">Suggested fee lines (ex GST, staff can change)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {draft.fee_lines.map((line, i) => (
            <div key={i} className="flex gap-2">
              <Input
                aria-label={`Fee line ${i + 1} description`}
                value={line.description}
                onChange={(e) => set("fee_lines", draft.fee_lines.map((l, j) => (j === i ? { ...l, description: e.target.value } : l)))}
              />
              <Input
                aria-label={`Fee line ${i + 1} amount`}
                className="w-40"
                type="number"
                min={0}
                step="0.01"
                value={line.cost}
                onChange={(e) => set("fee_lines", draft.fee_lines.map((l, j) => (j === i ? { ...l, cost: Number(e.target.value) || 0 } : l)))}
              />
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove fee line ${i + 1}`} onClick={() => set("fee_lines", draft.fee_lines.filter((_, j) => j !== i))}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => set("fee_lines", [...draft.fee_lines, { description: "", cost: 0 }])}>
            <Plus className="mr-2 h-4 w-4" />
            Add fee line
          </Button>
        </CardContent>
      </Card>

      {SECTIONS.map(({ key, label }) => (
        <Card key={key} className="rounded-card border border-border shadow-e1">
          <CardHeader>
            <CardTitle className="text-base">{label}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1 md:col-span-2">
              <Label htmlFor={`tpl-${key}`}>Prefilled text</Label>
              <Textarea id={`tpl-${key}`} className="min-h-[120px]" value={draft.sections[key] ?? ""} onChange={(e) => setText("sections", key, e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`tpl-${key}-tip`}>Guidance shown beside it</Label>
              <Textarea id={`tpl-${key}-tip`} className="min-h-[120px]" value={draft.guidance[key] ?? ""} onChange={(e) => setText("guidance", key, e.target.value)} />
            </div>
          </CardContent>
        </Card>
      ))}

      <Card className="rounded-card border border-border shadow-e1">
        <CardHeader>
          <CardTitle className="text-base">Notes for AVA</CardTitle>
        </CardHeader>
        <CardContent>
          <Label htmlFor="tpl-ava" className="sr-only">Notes for AVA</Label>
          <Textarea id="tpl-ava" value={draft.ava_notes} onChange={(e) => set("ava_notes", e.target.value)} />
        </CardContent>
      </Card>

      <Card className="rounded-card border border-border shadow-e1">
        <CardContent className="space-y-4 pt-6">
          <div className="flex items-center gap-2">
            <Checkbox id="tpl-approved" checked={draft.approved} onCheckedChange={(v) => set("approved", v === true)} />
            <Label htmlFor="tpl-approved">Approved (removes the &ldquo;Draft template&rdquo; note on the create page)</Label>
          </div>
          <Button onClick={() => void save()} disabled={saving}>
            Save template
          </Button>
          <div className="text-sm">
            <p className="font-medium">History</p>
            {history.length === 0 ? (
              <p className="text-muted-foreground">Built-in draft. Not saved by anyone yet.</p>
            ) : (
              <ul className="space-y-1 text-muted-foreground">
                {history.map((h) => (
                  <li key={h.id}>
                    {formatDateLong(h.created_at)}
                    {h.created_by ? ` by ${h.created_by}` : ""}
                    {h.approved ? " (approved)" : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
