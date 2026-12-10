"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatAUD } from "@/lib/format/money"
import type { ScopeDraft } from "@/lib/scopes/scopeDraft"
import { SCOPE_TEXT_SECTIONS } from "@/lib/scopes/scopeForm"
import type { TemplateTextKey } from "@/lib/scopes/scopeTemplates"

async function postDraft(body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch("/api/scopes-of-work/draft", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new Error(String(json.error ?? "AVA could not draft right now."))
  return json
}

/**
 * Brief step (Q219/Q220): write a few lines, press Draft with AVA, read the
 * card, press Fill form. Nothing reaches the form until that press.
 */
export function ScopeAvaBriefStep({
  enabled,
  clientName,
  scopeType,
  onFill,
}: {
  enabled: boolean
  clientName: string
  scopeType: string
  onFill: (draft: ScopeDraft) => void
}) {
  const [brief, setBrief] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<ScopeDraft | null>(null)
  const [filled, setFilled] = useState(false)

  if (!enabled) {
    return (
      <p className="text-sm text-muted-foreground">
        AVA drafting is off. The type&apos;s template text is already in the form. Carry on to Sections.
      </p>
    )
  }

  const ready = clientName.trim() !== "" && scopeType.trim() !== ""

  async function draftNow() {
    setBusy(true)
    setError(null)
    setDraft(null)
    setFilled(false)
    try {
      const json = await postDraft({ client_name: clientName, scope_type: scopeType, brief })
      setDraft(json.draft as ScopeDraft)
    } catch (e) {
      setError(e instanceof Error ? e.message : "AVA could not draft right now.")
    } finally {
      setBusy(false)
    }
  }

  const sectionCount = draft ? Object.keys(draft.sections).length : 0
  const fees = draft?.fee_lines.reduce((s, f) => s + f.cost, 0) ?? 0

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="scope-brief">Brief</Label>
        <p className="text-xs text-muted-foreground">
          A few lines: what the client wants, when it starts, a rough fee. AVA also reads the type&apos;s template, the
          client brain and this client&apos;s past scopes. AVA never invents a price.
        </p>
        <Textarea
          id="scope-brief"
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          maxLength={4000}
          className="min-h-[120px]"
        />
      </div>
      <Button type="button" onClick={() => void draftNow()} disabled={!ready || busy}>
        {busy ? "AVA is drafting…" : "Draft with AVA"}
      </Button>
      {!ready ? <p className="text-xs text-muted-foreground">Pick a client and a type on step 1 first.</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-status-critical-fg">
          {error}
        </p>
      ) : null}
      {draft ? (
        <div className="space-y-2 rounded-card bg-surface-panel p-4 text-sm">
          <p role="status" className="font-semibold">AVA&apos;s draft is ready.</p>
          <p>
            {sectionCount} sections and {draft.fee_lines.length} fee lines, {formatAUD(fees)} in total.
          </p>
          {draft.price_note ? <p className="text-muted-foreground">{draft.price_note}</p> : null}
          {draft.questions.length ? (
            <div>
              <p className="font-medium">AVA asks:</p>
              <ul className="list-disc pl-5">
                {draft.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="text-muted-foreground">
            Fill form replaces the text in those sections and the fee lines. Payment terms and the billing schedule stay as
            they are. You then check each section before saving.
          </p>
          <Button
            type="button"
            disabled={filled}
            onClick={() => {
              onFill(draft)
              setFilled(true)
            }}
          >
            {filled ? "Filled. Check each section next." : "Fill form"}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** Under a section AVA drafted: the tag, Looks right, and Ask AVA to change this. */
export function ScopeAvaSectionTools({
  sectionKey,
  drafted,
  reviewed,
  enabled,
  clientName,
  scopeType,
  current,
  onReviewed,
  onReplace,
}: {
  sectionKey: TemplateTextKey
  drafted: boolean
  reviewed: boolean
  enabled: boolean
  clientName: string
  scopeType: string
  current: string
  onReviewed: () => void
  onReplace: (text: string) => void
}) {
  const [ask, setAsk] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [proposal, setProposal] = useState<string | null>(null)
  if (!enabled) return null
  const label = SCOPE_TEXT_SECTIONS.find((s) => s.key === sectionKey)?.label ?? sectionKey

  async function askNow() {
    setBusy(true)
    setError(null)
    try {
      const json = await postDraft({
        client_name: clientName,
        scope_type: scopeType,
        section: { key: sectionKey, current, instruction: ask },
      })
      setProposal(String(json.text ?? ""))
    } catch (e) {
      setError(e instanceof Error ? e.message : "AVA could not change this right now.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      {drafted ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-surface-panel px-2 py-0.5 font-medium">
            {reviewed ? "Drafted by AVA, checked" : "Drafted by AVA"}
          </span>
          {!reviewed ? (
            <Button type="button" size="sm" variant="outline" onClick={onReviewed}>
              Looks right
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          placeholder="Ask AVA to change this, e.g. make it shorter"
          aria-label={`Ask AVA to change ${label}`}
          maxLength={1000}
          className="max-w-md"
        />
        <Button type="button" size="sm" variant="outline" disabled={!ask.trim() || busy} onClick={() => void askNow()}>
          {busy ? "Asking…" : "Ask AVA"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-xs text-status-critical-fg">
          {error}
        </p>
      ) : null}
      {proposal ? (
        <div className="space-y-2 rounded-card bg-surface-panel p-3 text-sm">
          <p role="status" className="sr-only">
            AVA suggests new text for {label}.
          </p>
          <p className="whitespace-pre-wrap">{proposal}</p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onReplace(proposal)
                setProposal(null)
                setAsk("")
              }}
            >
              Use this
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setProposal(null)}>
              Keep mine
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
