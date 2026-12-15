"use client"

/**
 * Admin > Onboarding checklist (CC1, Luke Q570 and Q571). The full (30 day) and
 * light (14 day) client onboarding checklists. Change an item, add one, or turn
 * one off; nothing is deleted. Which items AV ticks itself is fixed by the code.
 */
import { useCallback, useEffect, useState } from "react"

import { AdminGuard } from "@/components/guards/AdminGuard"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { useToast } from "@/components/ui/use-toast"
import { ONBOARDING_TEMPLATES, PHASES, TEMPLATE_LABEL, type OnboardingTemplate, type Required } from "@/lib/clientOnboarding/template"

type Item = {
  key: string
  phase: number
  label: string
  ownerRole: string
  how: string
  dueDay: number
  required: Required
  auto: string | null
  sort: number
  active: boolean
}
type Load = { status: "loading" } | { status: "error" } | { status: "ok"; ready: boolean; items: Item[] }

const BLANK: Item = { key: "", phase: 1, label: "", ownerRole: "Account lead", how: "Tick", dueDay: 5, required: "D30", auto: null, sort: 1000, active: true }

function ChecklistPage() {
  const { toast } = useToast()
  const [template, setTemplate] = useState<OnboardingTemplate>("full")
  const [load, setLoad] = useState<Load>({ status: "loading" })

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" })
    try {
      const res = await fetch(`/api/admin/onboarding-templates?template=${template}`, { credentials: "include", cache: "no-store" })
      if (!res.ok) return setLoad({ status: "error" })
      setLoad({ status: "ok", ...(await res.json()) })
    } catch {
      setLoad({ status: "error" })
    }
  }, [template])
  useEffect(() => {
    void refresh()
  }, [refresh])

  const save = async (item: Item, isNew: boolean) => {
    const res = await fetch("/api/admin/onboarding-templates", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...item, template, isNew }),
    })
    const json = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) {
      toast({ title: "Not saved", description: json.error ?? "Try again.", variant: "destructive" })
      return false
    }
    toast({ title: `Saved ${item.key}` })
    await refresh()
    return true
  }

  return (
    <PageShell>
      <PageHeader
        title="Onboarding checklist"
        lede="The items every new client's Onboarding tab starts from. A change reaches every client being onboarded on this checklist. R items are needed before the client is Ready; D30 items before the Day 30 close. Due day counts from the day set-up started."
        actions={
          <Segmented
            value={template}
            onValueChange={(v) => {
              if (v === "full" || v === "light") setTemplate(v)
            }}
            aria-label="Checklist"
          >
            {ONBOARDING_TEMPLATES.map((t) => (
              <SegmentedItem key={t} value={t}>
                {TEMPLATE_LABEL[t]}
              </SegmentedItem>
            ))}
          </Segmented>
        }
      />
      {load.status === "loading" ? <LoadingState rows={8} /> : null}
      {load.status === "error" ? <ErrorState message="The checklist could not be loaded." onRetry={() => void refresh()} /> : null}
      {load.status === "ok" && !load.ready ? (
        <p className="rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">Run SQL 0168 first.</p>
      ) : null}
      {load.status === "ok" && load.ready ? (
        <div className="space-y-4">
          {PHASES.map(({ phase, label }) => {
            const items = load.items.filter((i) => i.phase === phase)
            if (items.length === 0) return null
            return (
              <section key={phase} className="rounded-card border border-border bg-card p-4">
                <h2 className="mb-2 text-sm font-semibold">
                  Phase {phase}. {label}
                </h2>
                <ul className="divide-y divide-border">
                  {items.map((item) => (
                    <ItemEditor key={item.key} item={item} onSave={save} />
                  ))}
                </ul>
              </section>
            )
          })}
          <section className="rounded-card border border-border bg-card p-4">
            <h2 className="mb-2 text-sm font-semibold">Add an item</h2>
            <ul>
              <ItemEditor key={`new-${load.items.length}`} item={BLANK} isNew onSave={save} />
            </ul>
          </section>
        </div>
      ) : null}
    </PageShell>
  )
}

function ItemEditor({ item, isNew = false, onSave }: { item: Item; isNew?: boolean; onSave: (item: Item, isNew: boolean) => Promise<boolean> }) {
  const [draft, setDraft] = useState(item)
  const [busy, setBusy] = useState(false)
  useEffect(() => setDraft(item), [item])
  const changed = JSON.stringify(draft) !== JSON.stringify(item)
  const set = <K extends keyof Item>(k: K, v: Item[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const num = (v: string) => (v.trim() === "" ? NaN : Number(v))
  return (
    <li className="grid gap-2 py-2.5 lg:grid-cols-[4rem_3.5rem_1fr_12rem_5rem_6rem_auto_auto] lg:items-center">
      <Input aria-label="Item number" value={draft.key} disabled={!isNew} onChange={(e) => set("key", e.target.value)} placeholder="1.21" />
      <Input aria-label="Phase" type="number" min={1} max={5} value={draft.phase} onChange={(e) => set("phase", num(e.target.value))} />
      <div className="space-y-1">
        <Input aria-label="Item" value={draft.label} onChange={(e) => set("label", e.target.value)} placeholder="What has to be done" />
        {draft.auto ? <p className="text-xs text-muted-foreground">AV ticks this itself when it sees the evidence ({draft.auto}).</p> : null}
      </div>
      <Input aria-label="Owner" value={draft.ownerRole} onChange={(e) => set("ownerRole", e.target.value)} />
      <Input aria-label="Due day" type="number" min={0} max={365} value={draft.dueDay} onChange={(e) => set("dueDay", num(e.target.value))} />
      <Segmented
        value={draft.required}
        onValueChange={(v) => {
          if (v === "R" || v === "D30") set("required", v)
        }}
        aria-label="Needed for"
      >
        <SegmentedItem value="R">R</SegmentedItem>
        <SegmentedItem value="D30">D30</SegmentedItem>
      </Segmented>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <Switch checked={draft.active} onCheckedChange={(v) => set("active", v)} aria-label="In use" />
        In use
      </label>
      <Button
        size="sm"
        disabled={busy || !changed}
        onClick={async () => {
          setBusy(true)
          const ok = await onSave(isNew ? { ...draft, sort: 10000 } : draft, isNew)
          setBusy(false)
          if (ok && isNew) setDraft(BLANK)
        }}
      >
        {isNew ? "Add" : "Save"}
      </Button>
    </li>
  )
}

export default function Page() {
  return (
    <AdminGuard>
      <ChecklistPage />
    </AdminGuard>
  )
}
