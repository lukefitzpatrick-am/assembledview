"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Copy, Download, Plus, Save, Trash2 } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { DateInput } from "@/components/ui/date-input"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { MoneyInput } from "@/components/ui/MoneyInput"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { Textarea } from "@/components/ui/textarea"
import { formatMoney } from "@/lib/format/money"
import {
  buildNames,
  checkBuild,
  CTA_OPTIONS,
  newKey,
  PLACEMENT_OPTIONS,
  planDrift,
  seedSpec,
  type BuildAd,
  type BuildAdSet,
  type BuildCampaign,
  type BuildSpec,
  type MetaSettings,
  type PlanGlobalsLite,
  type PlanMetaLine,
} from "@/lib/meta/builder"
import { PICKLISTS } from "@/lib/naming/templates"
import { toCentsOrNull } from "@/lib/money"
import { failureText, readApiError } from "@/lib/http/readApiError"

type LoadResponse = {
  mbaNumber: string
  plan: { versionNumber: number; globals: PlanGlobalsLite; lines: PlanMetaLine[] }
  build: { spec: BuildSpec; versionNumber: number | null; updatedBy: string; updatedAt: string } | null
  tablesReady: boolean
  profile: { settings: MetaSettings; updatedBy: string | null; updatedAt: string | null }
}

const ATTRIBUTION_LABEL: Record<MetaSettings["attribution"], string> = {
  "7d_click_1d_view": "7 day click, 1 day view",
  "7d_click": "7 day click",
  "1d_click": "1 day click",
  "1d_click_1d_view": "1 day click, 1 day view",
}
const LOCATION_LABEL: Record<MetaSettings["locationTypes"], string> = {
  home_recent: "Living in or recently in",
  home: "Living in",
}
const BID_LABEL: Record<MetaSettings["bidStrategy"], string> = {
  LOWEST_COST_WITHOUT_CAP: "Highest volume",
  COST_CAP: "Cost per result goal",
}

function todayToken(): string {
  const d = new Date()
  return `${String(d.getDate()).padStart(2, "0")}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getFullYear()).slice(2)}`
}

function Pick({ label, value, options, onChange, labels }: {
  label: string
  value: string
  options: readonly string[]
  onChange: (v: string) => void
  labels?: Record<string, string>
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-8 text-xs">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {labels?.[o] ?? o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * Meta ad builder phase 1 (Luke, Q300-313, Q753-756): build campaigns, ad sets
 * and ads from the published plan, check them, save in AV and download a Meta
 * bulk import sheet. Nothing is sent to Meta from this screen.
 */
export function MetaAdsBuilder({ mbaNumber }: { mbaNumber: string }) {
  const [data, setData] = useState<LoadResponse | null>(null)
  const [spec, setSpec] = useState<BuildSpec | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  // Bumped on every edit, so a save only clears dirty if nothing changed while it ran.
  const revision = useRef(0)
  const [profileDraft, setProfileDraft] = useState<MetaSettings | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const r = await fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/meta-ads`, { credentials: "include" })
      if (r.status === 404) throw new Error("This plan has no published version yet. Publish it first.")
      if (!r.ok) throw new Error(failureText(await readApiError(r, "This couldn't load. Try again.")))
      const body = (await r.json()) as LoadResponse
      setData(body)
      setSpec(body.build?.spec ?? seedSpec(body.plan.lines))
      setDirty(!body.build)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [mbaNumber])

  useEffect(() => {
    void load()
  }, [load])

  const lines = useMemo(() => data?.plan.lines ?? [], [data])
  const names = useMemo(() => (spec && data ? buildNames(spec, data.plan.globals, lines) : null), [spec, data, lines])
  const issues = useMemo(() => (spec && names ? checkBuild(spec, lines, names) : []), [spec, names, lines])
  const drift = useMemo(
    () => (spec && data ? planDrift(spec, lines, data.build?.versionNumber, data.plan.versionNumber) : []),
    [spec, lines, data],
  )
  const errorCount = issues.filter((i) => i.level === "error").length

  if (error) return <ErrorState title="Could not open the Meta ads builder" message={error} onRetry={() => void load()} />
  if (!data || !spec || !names) return <LoadingState rows={4} />

  const profile = data.profile.settings
  const update = (next: BuildSpec) => {
    setSpec(next)
    setDirty(true)
    revision.current += 1
    setNotice(null)
  }
  const patchCampaign = (key: string, p: Partial<BuildCampaign>) =>
    update({ ...spec, campaigns: spec.campaigns.map((c) => (c.key === key ? { ...c, ...p } : c)) })
  const patchAdSet = (key: string, p: Partial<BuildAdSet>) =>
    update({ ...spec, adSets: spec.adSets.map((s) => (s.key === key ? { ...s, ...p } : s)) })
  const patchAd = (key: string, p: Partial<BuildAd>) => update({ ...spec, ads: spec.ads.map((a) => (a.key === key ? { ...a, ...p } : a)) })
  const lineOf = (id: string) => lines.find((l) => l.lineItemId === id)

  const addCampaign = () =>
    update({
      ...spec,
      campaigns: [...spec.campaigns, { key: newKey("c"), platformCode: "fbig", objective: "awareness", timing: spec.campaigns[0]?.timing ?? "", custom: "" }],
    })
  const addAdSet = (campaignKey: string) => {
    const line = lines[0]
    update({
      ...spec,
      adSets: [
        ...spec.adSets,
        { key: newKey("s"), campaignKey, lineItemId: line?.lineItemId ?? "", geo: "au", custom: "", budgetCents: 0, start: line?.start ?? "", end: line?.end ?? "" },
      ],
    })
  }
  const addAd = (from?: BuildAd) =>
    update({
      ...spec,
      ads: [
        ...spec.ads,
        from
          ? { ...from, key: newKey("a"), content: `${from.content}_v2` }
          : { key: newKey("a"), adType: "image", content: "", date: todayToken(), primaryText: "", headline: "", description: "", cta: "LEARN_MORE", url: "", adSetKeys: spec.adSets.map((s) => s.key) },
      ],
    })

  async function save() {
    const startedAt = revision.current
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/meta-ads`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spec, versionNumber: data!.plan.versionNumber }),
      })
      if (r.status === 503) throw new Error("Saving needs SQL 0180 to be run in Supabase first.")
      if (!r.ok) throw new Error(failureText(await readApiError(r, "This wasn't saved. Try again. Nothing was saved.")))
      if (revision.current === startedAt) setDirty(false)
      setData((d) => (d ? { ...d, build: { spec: spec!, versionNumber: d.plan.versionNumber, updatedBy: "you", updatedAt: new Date().toISOString() } } : d))
      setNotice("Saved in AV. Nothing has been sent to Meta.")
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function saveProfile() {
    if (!profileDraft) return
    const r = await fetch("/api/admin/meta-defaults", {
      method: "PUT",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: profileDraft }),
    }).catch(() => null)
    if (!r) return setNotice("Could not reach AV to save the defaults. Try again.")
    if (!r.ok) {
      setNotice(r.status === 503 ? "Saving the defaults needs SQL 0180 to be run in Supabase first." : `Could not save the defaults (HTTP ${r.status})`)
      return
    }
    setData({ ...data!, profile: { ...data!.profile, settings: profileDraft } })
    setProfileDraft(null)
    setNotice("Assembled defaults saved.")
  }

  const issuesFor = (key: string) => issues.filter((i) => i.key === key)
  const issueBadges = (k: string) =>
    issuesFor(k).map((i, n) => (
      <Badge key={n} variant={i.level === "error" ? "destructive" : "warning"} className="mr-1 mt-1">
        {i.message}
      </Badge>
    ))

  return (
    <div className="space-y-6" data-meta-ads-builder="">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={`/mediaplans/mba/${encodeURIComponent(mbaNumber)}/trafficking`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Trafficking
          </Link>
          <h1 className="text-2xl font-semibold">Meta ads</h1>
          <p className="text-sm text-muted-foreground">
            {data.plan.globals.client} · {data.plan.globals.campaign} · {mbaNumber} · version {data.plan.versionNumber} (published)
            {data.build ? ` · last saved by ${data.build.updatedBy}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void save()} disabled={saving || !data.tablesReady} aria-busy={saving}>
            <Save className="mr-1.5 h-4 w-4" aria-hidden /> {dirty ? "Save build" : "Saved"}
          </Button>
          {dirty || errorCount > 0 || !data.build || !data.tablesReady ? (
            <Button variant="outline" disabled title={errorCount > 0 ? "Fix the errors under Checks first" : "Save the build first"}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden /> Download bulk sheet
            </Button>
          ) : (
            <a href={`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/meta-ads/bulk-sheet`} className={buttonVariants({ variant: "outline" })}>
              <Download className="mr-1.5 h-4 w-4" aria-hidden /> Download bulk sheet
            </a>
          )}
        </div>
      </div>

      {!data.tablesReady ? (
        <Alert>
          <AlertTitle>Saving is not set up yet</AlertTitle>
          <AlertDescription>Run SQL 0180 in Supabase. Until then you can build and check here, but not save or download.</AlertDescription>
        </Alert>
      ) : null}
      {notice ? <p role="status" className="text-sm">{notice}</p> : null}
      {lines.length === 0 ? (
        <Alert>
          <AlertTitle>No Meta lines on this plan</AlertTitle>
          <AlertDescription>The published plan has no Social lines on Facebook or Instagram.</AlertDescription>
        </Alert>
      ) : null}
      {drift.length ? (
        <Alert>
          <AlertTitle>The plan changed since this build was saved</AlertTitle>
          <AlertDescription>
            {drift.map((d) => (
              <span key={d.key} className="block">
                {names.adSets[d.key] ?? d.key}: {d.message}. Check the ad set and save to accept.
              </span>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Plan to Meta</CardTitle>
          <CardDescription>
            You decide the structure. A plan line can have several campaigns and ad sets. Each ad set is tied to one plan line, so its name ends in that line id. Budgets are net media.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {spec.campaigns.map((c) => (
            <section key={c.key} className="space-y-3 rounded-card border border-border p-3" aria-label={`Campaign ${names.campaigns[c.key] ?? ""}`}>
              <div className="grid gap-2 sm:grid-cols-[6rem_10rem_8rem_1fr_auto]">
                <Pick label="Platform" value={c.platformCode} options={["fbig", "fb", "ig"]} onChange={(v) => patchCampaign(c.key, { platformCode: v })} />
                <Pick label="Objective" value={c.objective} options={PICKLISTS.meta_objectives} onChange={(v) => patchCampaign(c.key, { objective: v })} />
                <Pick label="Timing" value={c.timing} options={PICKLISTS.fy_quarters} onChange={(v) => patchCampaign(c.key, { timing: v })} />
                <Input aria-label="Campaign custom" placeholder="Custom (optional)" className="h-8 text-xs" value={c.custom} onChange={(e) => patchCampaign(c.key, { custom: e.target.value })} />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Remove campaign"
                  onClick={() => {
                    const gone = new Set(spec.adSets.filter((s) => s.campaignKey === c.key).map((s) => s.key))
                    update({
                      ...spec,
                      campaigns: spec.campaigns.filter((x) => x.key !== c.key),
                      adSets: spec.adSets.filter((s) => !gone.has(s.key)),
                      ads: spec.ads.map((a) => ({ ...a, adSetKeys: a.adSetKeys.filter((k) => !gone.has(k)) })),
                    })
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              </div>
              <p className="font-mono text-xs break-all">
                <Badge variant="outline" className="mr-2">Campaign</Badge>
                {names.campaigns[c.key] ?? "-"}
              </p>
              {issueBadges(c.key)}

              {spec.adSets.filter((s) => s.campaignKey === c.key).map((s) => {
                const overridden = !!s.settings && Object.keys(s.settings).length > 0
                return (
                  <div key={s.key} className="ml-4 space-y-2 border-l border-border pl-3">
                    <div className="grid gap-2 sm:grid-cols-[11rem_6rem_1fr_9rem_9rem_9rem_auto]">
                      <Pick
                        label="Plan line"
                        value={s.lineItemId}
                        options={lines.map((l) => l.lineItemId)}
                        onChange={(v) => {
                          const l = lineOf(v)
                          patchAdSet(s.key, { lineItemId: v, start: l?.start ?? s.start, end: l?.end ?? s.end })
                        }}
                      />
                      <Pick label="Geo" value={s.geo} options={PICKLISTS.geo} onChange={(v) => patchAdSet(s.key, { geo: v })} />
                      <Input aria-label="Ad set custom" placeholder="Custom (optional)" className="h-8 text-xs" value={s.custom} onChange={(e) => patchAdSet(s.key, { custom: e.target.value })} />
                      <MoneyInput aria-label="Ad set budget" className="h-8 text-xs" value={s.budgetCents / 100} onChange={(v) => patchAdSet(s.key, { budgetCents: toCentsOrNull(v) ?? 0 })} />
                      <DateInput aria-label="Ad set start" className="h-8 text-xs" value={s.start} onValueChange={(v) => patchAdSet(s.key, { start: v })} />
                      <DateInput aria-label="Ad set end" className="h-8 text-xs" value={s.end} onValueChange={(v) => patchAdSet(s.key, { end: v })} />
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Split this ad set"
                          title="Split: copy this ad set with half the budget each"
                          onClick={() => {
                            const half = Math.floor(s.budgetCents / 2)
                            const copy = { ...s, key: newKey("s"), budgetCents: s.budgetCents - half }
                            update({
                              ...spec,
                              adSets: spec.adSets.flatMap((x) => (x.key === s.key ? [{ ...x, budgetCents: half }, copy] : [x])),
                              ads: spec.ads.map((a) => (a.adSetKeys.includes(s.key) ? { ...a, adSetKeys: [...a.adSetKeys, copy.key] } : a)),
                            })
                          }}
                        >
                          <Copy className="h-4 w-4" aria-hidden />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Remove ad set"
                          onClick={() =>
                            update({
                              ...spec,
                              adSets: spec.adSets.filter((x) => x.key !== s.key),
                              ads: spec.ads.map((a) => ({ ...a, adSetKeys: a.adSetKeys.filter((k) => k !== s.key) })),
                            })
                          }
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </Button>
                      </div>
                    </div>
                    <p className="font-mono text-xs break-all">
                      <Badge variant="secondary" className="mr-2">Ad set</Badge>
                      {names.adSets[s.key] ?? "-"}
                      {overridden ? <Badge variant="warning" className="ml-2">Changed from defaults</Badge> : null}
                    </p>
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground">Settings for this ad set</summary>
                      <p className="mt-1 text-muted-foreground">Kept with the build for the push. The bulk sheet carries URL tags only: set these in Ads Manager after import (C-776).</p>
                      <div className="mt-2 grid gap-2 sm:grid-cols-3">
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={s.settings?.advantageAudience ?? profile.advantageAudience}
                            onCheckedChange={(v) => patchAdSet(s.key, { settings: { ...s.settings, advantageAudience: v === true } })}
                          />
                          Advantage audience on
                        </label>
                        <Pick
                          label="Attribution"
                          value={s.settings?.attribution ?? profile.attribution}
                          options={Object.keys(ATTRIBUTION_LABEL)}
                          labels={ATTRIBUTION_LABEL}
                          onChange={(v) => patchAdSet(s.key, { settings: { ...s.settings, attribution: v as MetaSettings["attribution"] } })}
                        />
                        <Pick
                          label="Location"
                          value={s.settings?.locationTypes ?? profile.locationTypes}
                          options={Object.keys(LOCATION_LABEL)}
                          labels={LOCATION_LABEL}
                          onChange={(v) => patchAdSet(s.key, { settings: { ...s.settings, locationTypes: v as MetaSettings["locationTypes"] } })}
                        />
                      </div>
                      {overridden ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Input
                            aria-label="Reason for changing defaults"
                            placeholder="Why this ad set differs from Assembled defaults"
                            className="h-8 max-w-md text-xs"
                            value={s.overrideReason ?? ""}
                            onChange={(e) => patchAdSet(s.key, { overrideReason: e.target.value })}
                          />
                          <Button size="sm" variant="ghost" onClick={() => patchAdSet(s.key, { settings: undefined, overrideReason: undefined })}>
                            Back to defaults
                          </Button>
                        </div>
                      ) : null}
                    </details>
                    {issueBadges(s.key)}
                  </div>
                )
              })}
              <Button size="sm" variant="outline" onClick={() => addAdSet(c.key)} disabled={lines.length === 0}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add ad set
              </Button>
            </section>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={addCampaign}>
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add campaign
            </Button>
            <Button size="sm" variant="ghost" onClick={() => update({ ...seedSpec(lines), ads: [] })}>
              Start again from the plan
            </Button>
          </div>

          {lines.length ? (
            <div className="overflow-auto rounded-card border border-border">
              <table className="w-full text-xs" aria-label="Plan lines and their ad sets">
                <thead className="bg-muted/40">
                  <tr className="text-left">
                    <th scope="col" className="p-2">Plan line</th>
                    <th scope="col" className="p-2">Dates</th>
                    <th scope="col" className="p-2 text-right">Planned media</th>
                    <th scope="col" className="p-2 text-right">In ad sets</th>
                    <th scope="col" className="p-2">Ad sets</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const sets = spec.adSets.filter((s) => s.lineItemId === l.lineItemId)
                    const total = sets.reduce((n, s) => n + s.budgetCents, 0)
                    return (
                      <tr key={l.lineItemId} className="border-t border-border">
                        <td className="p-2 font-mono">{l.lineItemId}</td>
                        <td className="p-2">{l.start} to {l.end}</td>
                        <td className="num p-2 text-right">{formatMoney(l.netMediaCents / 100)}</td>
                        <td className="num p-2 text-right">
                          {formatMoney(total / 100)} {total > l.netMediaCents ? <Badge variant="warning">Over</Badge> : null}
                        </td>
                        <td className="p-2">{sets.length || <Badge variant="warning">None</Badge>}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ads</CardTitle>
          <CardDescription>
            One row per ad. Tick the ad sets it goes into: each tick is one Meta ad. Copy a row to make a variation. Ad names come from the naming rules.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {spec.ads.map((a) => (
            <section key={a.key} className="space-y-2 rounded-card border border-border p-3" aria-label={`Ad ${names.ads[a.key] ?? ""}`}>
              <div className="grid gap-2 sm:grid-cols-[9rem_1fr_7rem_auto]">
                <Pick label="Ad type" value={a.adType} options={PICKLISTS.meta_formats} onChange={(v) => patchAd(a.key, { adType: v })} />
                <Input aria-label="Ad content" placeholder="Content, e.g. hero_burger" className="h-8 text-xs" value={a.content} onChange={(e) => patchAd(a.key, { content: e.target.value })} />
                <Input aria-label="Ad date" placeholder="ddmmyy" className="h-8 text-xs" value={a.date} onChange={(e) => patchAd(a.key, { date: e.target.value })} />
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label="Copy ad" onClick={() => addAd(a)}>
                    <Copy className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label="Remove ad" onClick={() => update({ ...spec, ads: spec.ads.filter((x) => x.key !== a.key) })}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              </div>
              <p className="font-mono text-xs break-all">
                <Badge variant="outline" className="mr-2">Ad</Badge>
                {names.ads[a.key] ?? "-"}
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                <div>
                  <Label htmlFor={`${a.key}-pt`} className="text-xs">Primary text ({a.primaryText.length}/125 shown)</Label>
                  <Textarea id={`${a.key}-pt`} rows={3} className="text-xs" value={a.primaryText} onChange={(e) => patchAd(a.key, { primaryText: e.target.value })} />
                </div>
                <div className="grid gap-2">
                  <div>
                    <Label htmlFor={`${a.key}-h`} className="text-xs">Headline ({a.headline.length}/40)</Label>
                    <Input id={`${a.key}-h`} className="h-8 text-xs" value={a.headline} onChange={(e) => patchAd(a.key, { headline: e.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor={`${a.key}-d`} className="text-xs">Description ({a.description.length}/30)</Label>
                    <Input id={`${a.key}-d`} className="h-8 text-xs" value={a.description} onChange={(e) => patchAd(a.key, { description: e.target.value })} />
                  </div>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-[11rem_1fr]">
                <Pick label="Call to action" value={a.cta} options={CTA_OPTIONS} onChange={(v) => patchAd(a.key, { cta: v })} />
                <Input aria-label="Link" placeholder="https://" className="h-8 text-xs" value={a.url} onChange={(e) => patchAd(a.key, { url: e.target.value })} />
              </div>
              <fieldset className="flex flex-wrap gap-3 text-xs">
                <legend className="mb-1 text-muted-foreground">Goes into</legend>
                {spec.adSets.map((s) => (
                  <label key={s.key} className="flex items-center gap-1.5 font-mono">
                    <Checkbox
                      checked={a.adSetKeys.includes(s.key)}
                      onCheckedChange={(v) =>
                        patchAd(a.key, { adSetKeys: v === true ? [...a.adSetKeys, s.key] : a.adSetKeys.filter((k) => k !== s.key) })
                      }
                    />
                    {(names.adSets[s.key] ?? s.lineItemId).split("-").slice(-3).join("-")}
                  </label>
                ))}
              </fieldset>
              {issueBadges(a.key)}
            </section>
          ))}
          <Button size="sm" variant="outline" onClick={() => addAd()} disabled={spec.adSets.length === 0}>
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> Add ad
          </Button>
          <p className="text-xs text-muted-foreground">
            {spec.ads.reduce((n, a) => n + a.adSetKeys.filter((k) => spec.adSets.some((s) => s.key === k)).length, 0)} Meta ads from {spec.ads.length} rows.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Checks</CardTitle>
          <CardDescription>Errors stop the download. Warnings are for you to judge.</CardDescription>
        </CardHeader>
        <CardContent>
          {issues.length === 0 ? (
            <p className="text-sm text-muted-foreground">All checks pass.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {issues.map((i, n) => (
                <li key={n}>
                  <Badge variant={i.level === "error" ? "destructive" : "warning"} className="mr-2">
                    {i.level === "error" ? "Error" : "Warning"}
                  </Badge>
                  <span className="font-mono text-xs">{names.campaigns[i.key] ?? names.adSets[i.key] ?? names.ads[i.key] ?? i.key}</span>: {i.message}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Assembled defaults</CardTitle>
          <CardDescription>
            Every ad set uses these unless it says otherwise. Every Advantage+ creative enhancement is off, one by one.
            {data.profile.updatedBy ? ` Last changed by ${data.profile.updatedBy}.` : " Not yet reviewed by AJ (Q753)."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {profileDraft ? (
            <div className="space-y-3">
              <fieldset className="flex flex-wrap gap-3 text-xs">
                <legend className="mb-1 text-muted-foreground">Placements</legend>
                {PLACEMENT_OPTIONS.map((p) => (
                  <label key={p} className="flex items-center gap-1.5">
                    <Checkbox
                      checked={profileDraft.placements.includes(p)}
                      onCheckedChange={(v) =>
                        setProfileDraft({ ...profileDraft, placements: v === true ? [...profileDraft.placements, p] : profileDraft.placements.filter((x) => x !== p) })
                      }
                    />
                    {p.replace(/_/g, " ")}
                  </label>
                ))}
              </fieldset>
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-xs">
                  <Checkbox checked={profileDraft.advantageAudience} onCheckedChange={(v) => setProfileDraft({ ...profileDraft, advantageAudience: v === true })} />
                  Advantage audience on
                </label>
                <Pick label="Attribution" value={profileDraft.attribution} options={Object.keys(ATTRIBUTION_LABEL)} labels={ATTRIBUTION_LABEL} onChange={(v) => setProfileDraft({ ...profileDraft, attribution: v as MetaSettings["attribution"] })} />
                <Pick label="Location" value={profileDraft.locationTypes} options={Object.keys(LOCATION_LABEL)} labels={LOCATION_LABEL} onChange={(v) => setProfileDraft({ ...profileDraft, locationTypes: v as MetaSettings["locationTypes"] })} />
                <Pick label="Bid strategy" value={profileDraft.bidStrategy} options={Object.keys(BID_LABEL)} labels={BID_LABEL} onChange={(v) => setProfileDraft({ ...profileDraft, bidStrategy: v as MetaSettings["bidStrategy"] })} />
              </div>
              <div>
                <Label htmlFor="meta-url-tags" className="text-xs">URL tags</Label>
                <Input id="meta-url-tags" className="h-8 font-mono text-xs" value={profileDraft.urlTags} onChange={(e) => setProfileDraft({ ...profileDraft, urlTags: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void saveProfile()}>Save defaults</Button>
                <Button size="sm" variant="ghost" onClick={() => setProfileDraft(null)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <>
              <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[10rem_1fr]">
                <dt className="text-muted-foreground">Placements</dt>
                <dd>{profile.placements.map((p) => p.replace(/_/g, " ")).join(", ")}</dd>
                <dt className="text-muted-foreground">Advantage audience</dt>
                <dd>{profile.advantageAudience ? "On" : "Off"}</dd>
                <dt className="text-muted-foreground">Attribution</dt>
                <dd>{ATTRIBUTION_LABEL[profile.attribution]}</dd>
                <dt className="text-muted-foreground">Location</dt>
                <dd>{LOCATION_LABEL[profile.locationTypes]}</dd>
                <dt className="text-muted-foreground">Bid strategy</dt>
                <dd>{BID_LABEL[profile.bidStrategy]}</dd>
                <dt className="text-muted-foreground">URL tags</dt>
                <dd className="font-mono break-all">{profile.urlTags}</dd>
                <dt className="text-muted-foreground">Status on create</dt>
                <dd>Paused</dd>
              </dl>
              <Button size="sm" variant="outline" onClick={() => setProfileDraft(profile)}>Edit defaults</Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
