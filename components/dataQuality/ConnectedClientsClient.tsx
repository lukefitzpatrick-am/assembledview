"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"

import { DataQualityTabs } from "@/components/dataQuality/DataQualityTabs"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { StatusPill } from "@/components/ui/status-pill"
import { ErrorState, LoadingState } from "@/components/ui/states"
import type { ConnectedRow, ConnectedSource, NotComing } from "@/lib/dataQuality/connectedClients"
import { googleCustomerId } from "@/lib/dataQuality/renameSheets"
import type { MelbourneParts } from "@/lib/dates/melbourne"
import { formatMoney } from "@/lib/format/money"

type Payload = { now: MelbourneParts; sources: ConnectedSource[]; liveLinesError?: boolean }

const numberFmt = new Intl.NumberFormat("en-AU")

function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" })
}

const plans = (mbas: readonly string[]) => mbas.map((m) => m.toUpperCase()).join(", ")

function matches(q: string, clientName: string | null, mbas: readonly string[]): boolean {
  if (!q) return true
  return Boolean(clientName?.toLowerCase().includes(q)) || mbas.some((m) => m.includes(q))
}

const HINT: Record<ConnectedSource["via"], string> = {
  Fivetran: "Check the account is connected in Fivetran.",
  "Email file": "Check the partner is still emailing the report.",
}

/** Data quality > Connected clients (Luke 16 Dec): who is coming through each source, and live clients with nothing coming through. */
export function ConnectedClientsClient() {
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [query, setQuery] = useState("")

  useEffect(() => {
    let live = true
    setError(false)
    fetch("/api/data-quality/clients", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: Payload) => live && setData(json))
      .catch(() => live && setError(true))
    return () => {
      live = false
    }
  }, [reloadKey])

  const q = query.trim().toLowerCase()
  const shown = useMemo(
    () =>
      (data?.sources ?? []).map((s) => ({
        source: s,
        rows: s.rows.filter((r) => matches(q, r.clientName, r.mbas)),
        notComing: s.notComing.filter((g) => matches(q, g.clientName, g.mbas)),
      })),
    [data, q],
  )
  const clientCount = shown.reduce((n, s) => n + s.rows.filter((r) => r.mbas.length).length, 0)

  return (
    <PageShell>
      <PageHeader title="Data quality" lede="Who is coming through each data source in the last 30 days, and clients with a live plan line on a source but no data from it." />
      <DataQualityTabs current="/data-quality/clients" />

      {error ? (
        <ErrorState title="Couldn't read the connected clients from Snowflake" onRetry={() => setReloadKey((k) => k + 1)} />
      ) : !data ? (
        <LoadingState rows={8} />
      ) : (
        <>
          <div className="max-w-sm space-y-1">
            <Label htmlFor="dq-clients-find">Find a client</Label>
            <Input id="dq-clients-find" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Client name or plan number" autoComplete="off" />
            <p aria-live="polite" className="sr-only">
              {q ? `${clientCount} client row${clientCount === 1 ? "" : "s"} match` : ""}
            </p>
          </div>
          {data.liveLinesError ? (
            <p role="note" className="rounded-input bg-tone-attention-bg px-3 py-2 text-sm text-tone-attention-fg">
              The plan details didn&apos;t load, so clients with nothing coming through are not listed. Refresh to try again.
            </p>
          ) : null}
          {shown.map(({ source, rows, notComing }) => (
            <SourceSection key={source.key} source={source} rows={rows} notComing={notComing} filtered={Boolean(q)} />
          ))}
        </>
      )}
    </PageShell>
  )
}

function SourceSection({ source, rows, notComing, filtered }: { source: ConnectedSource; rows: ConnectedRow[]; notComing: NotComing[]; filtered: boolean }) {
  const headingId = `dq-connected-${source.key}`
  const empty = source.rows.length === 0 && source.notComing.length === 0
  return (
    <section aria-labelledby={headingId} className="space-y-3 rounded-card border border-border bg-card p-4">
      <h2 id={headingId} className="flex flex-wrap items-center gap-2 text-base font-semibold">
        {source.label}
        <Badge variant="outline" size="sm">
          <span className="sr-only">, comes in by </span>
          {source.via}
        </Badge>
      </h2>
      {empty ? (
        <p className="text-sm text-muted-foreground">Nothing in the last 30 days.</p>
      ) : rows.length === 0 && notComing.length === 0 ? (
        <p className="text-sm text-muted-foreground">{filtered ? "No client here matches your search." : "Nothing in the last 30 days."}</p>
      ) : null}
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <caption className="sr-only">{`${source.label}: clients coming through in the last 30 days`}</caption>
            <thead className="text-xs uppercase text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="px-3 py-2 text-left font-medium">Client</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Plans</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Account</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Last day in</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Status</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Rows</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Spend</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.clientName ?? ""}|${r.mbas.join(",")}|${r.accounts.map((a) => a.id ?? a.name).join(",")}`} className="border-b border-border last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {r.mbas.length ? (r.clientName ?? plans(r.mbas)) : <span className="text-muted-foreground">Not matched to a plan</span>}
                  </th>
                  <td className="px-3 py-2">{r.mbas.length ? plans(r.mbas) : "–"}</td>
                  <td className="px-3 py-2">
                    {r.accounts.length ? (
                      <ul className="space-y-0.5">
                        {r.accounts.map((a) => {
                          const id = a.id && source.key === "google_ads" ? googleCustomerId(a.id) : a.id
                          return (
                            <li key={a.id ?? `name:${a.name}`}>
                              {a.name && id ? (
                                <>
                                  {a.name} <span className="text-xs text-muted-foreground">{id}</span>
                                </>
                              ) : (
                                (a.name ?? id)
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    ) : source.via === "Email file" ? (
                      // One partner file each (Channel Factory, Vistar): the partner is the account.
                      <span className="text-muted-foreground">Partner file</span>
                    ) : (
                      <span className="text-muted-foreground">–</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{dayLabel(r.lastDay)}</td>
                  <td className="px-3 py-2">
                    <StatusPill tone={r.fresh ? "action" : "attention"} label={r.fresh ? "Up to date" : `Last in ${dayLabel(r.lastDay)}`} size="sm" />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{numberFmt.format(r.rows)}</td>
                  {/* Channel Factory's file carries no spend. */}
                  <td className="px-3 py-2 text-right tabular-nums">{source.key === "channel_factory" ? "–" : formatMoney(r.spend)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {notComing.length ? (
        <div className="space-y-1 rounded-input bg-tone-attention-bg px-3 py-2 text-tone-attention-fg">
          <h3 className="text-sm font-semibold">Live, nothing coming through</h3>
          <p className="text-xs">
            {HINT[source.via]}
            {source.rows.some((r) => !r.mbas.length) ? (
              <>
                {" "}Or its delivery is arriving under a name not linked to a plan:{" "}
                <Link href="/data-quality/sources" className="font-medium underline underline-offset-2">
                  link it on Sources
                </Link>
                .
              </>
            ) : null}
          </p>
          <ul className="divide-y divide-border">
            {notComing.map((g) => (
              <li key={`${g.clientName ?? ""}|${g.mbas.join(",")}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5 text-sm">
                <span className="font-medium">{g.clientName ?? plans(g.mbas)}</span>
                <span className="text-xs">
                  {plans(g.mbas)} · {g.lines} live line{g.lines === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
