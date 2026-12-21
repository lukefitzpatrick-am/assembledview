"use client"

/**
 * Admin > Errors (Q864): the errors staff hit, by reference, so an admin can
 * find "Ref 7F3KQ2" from a screenshot. Written by `apiErrorResponse`
 * (lib/errors/errorEvents.server.ts). Holds the plain message the person saw
 * and a cause with no typed values (Q863). Kept 30 days. Admins only.
 */
import { useSearchParams } from "next/navigation"
import { Suspense, useCallback, useEffect, useMemo, useState } from "react"

import { AdminGuard } from "@/components/guards/AdminGuard"
import { PageHeader } from "@/components/layout/PageHeader"
import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

type ErrorEvent = {
  ref: string
  occurredAt: string
  userEmail: string | null
  method: string
  route: string
  page: string | null
  action: string
  status: number
  code: string
  field: string | null
  message: string
  cause: string | null
}

type Payload = { ready: boolean; days: number; events: ErrorEvent[] }

const DAY_CHOICES = [1, 7, 30] as const

const WHEN = new Intl.DateTimeFormat("en-AU", {
  timeZone: BUSINESS_TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
})

function ErrorsPage() {
  const [days, setDays] = useState<number>(7)
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState(useSearchParams()?.get("ref") ?? "")
  const [openRef, setOpenRef] = useState<string | null>(null)

  const load = useCallback(async (span: number) => {
    setError(null)
    setData(null)
    try {
      const res = await fetch(`/api/admin/errors?days=${span}`, { cache: "no-store" })
      const body = (await res.json().catch(() => null)) as (Payload & { error?: string }) | null
      if (!res.ok || !body?.events) {
        setError(body?.error || "The Errors list couldn't load. Try again.")
        return
      }
      setData(body)
    } catch {
      setError("The app couldn't reach the server. Check your connection and try again.")
    }
  }, [])

  useEffect(() => {
    void load(days)
  }, [load, days])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^ref\s*/, "")
    const events = data?.events ?? []
    if (!q) return events
    return events.filter((e) =>
      [e.ref, e.userEmail, e.action, e.message, e.page, e.code].some((v) => v?.toLowerCase().includes(q)),
    )
  }, [data, query])

  return (
    <PageShell>
      <PageHeader
        title="Errors"
        lede="Errors people saw when something didn't save or load. Search by the Ref on their screenshot. Kept for 30 days."
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <label htmlFor="errors-search" className="text-xs text-muted-foreground">
            Search by Ref, person, action or message
          </label>
          <Input
            id="errors-search"
            className="w-72"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="7F3KQ2"
          />
        </div>
        <div className="flex gap-2" role="group" aria-label="Show the last">
          {DAY_CHOICES.map((d) => (
            <Button key={d} size="sm" variant={days === d ? "default" : "outline"} aria-pressed={days === d} onClick={() => setDays(d)}>
              {d === 1 ? "Today" : `${d} days`}
            </Button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        {error ? <ErrorState title="Errors list unavailable" message={error} onRetry={() => void load(days)} /> : null}
        {!data && !error ? <LoadingState /> : null}
        {data && !data.ready ? (
          <p className="rounded-card bg-am-sand p-4 text-sm">This list starts once SQL 0189 has been run in Supabase.</p>
        ) : null}
        {data?.ready && shown.length === 0 ? (
          <EmptyState
            title={query ? "No error matches that search" : "No errors"}
            message={query ? "Check the Ref, or show more days." : "Nobody has hit an error in this period."}
          />
        ) : null}
        {data?.ready && shown.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Ref</TableHead>
                <TableHead>Person</TableHead>
                <TableHead>What they were doing</TableHead>
                <TableHead>What they saw</TableHead>
                <TableHead>
                  <span className="sr-only">Details</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((e) => {
                const key = `${e.ref}-${e.occurredAt}`
                const open = openRef === key
                return (
                  <TableRow key={key} className="align-top">
                    <TableCell className="whitespace-nowrap tabular-nums">{WHEN.format(Date.parse(e.occurredAt))}</TableCell>
                    <TableCell className="font-mono">{e.ref}</TableCell>
                    <TableCell>{e.userEmail ?? "Unknown"}</TableCell>
                    <TableCell>
                      {e.action}
                      {e.page ? <div className="text-xs text-muted-foreground">{e.page}</div> : null}
                    </TableCell>
                    <TableCell className="max-w-md">
                      {e.message}
                      {(
                        <dl id={`error-${e.ref}-${e.occurredAt}`} hidden={!open} className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <dt>Code</dt>
                          <dd className="font-mono">{e.code}</dd>
                          <dt>Field</dt>
                          <dd className="font-mono">{e.field ?? "None"}</dd>
                          <dt>Request</dt>
                          <dd className="font-mono break-all">
                            {e.method} {e.route} ({e.status})
                          </dd>
                          <dt>Cause</dt>
                          <dd className="font-mono break-all">{e.cause ?? "None recorded"}</dd>
                        </dl>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-expanded={open}
                        aria-controls={`error-${e.ref}-${e.occurredAt}`}
                        onClick={() => setOpenRef(open ? null : key)}
                      >
                        {open ? "Hide details" : "Details"}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        ) : null}
      </div>
    </PageShell>
  )
}

export default function AdminErrorsPage() {
  return (
    <AdminGuard>
      <Suspense fallback={<LoadingState />}>
        <ErrorsPage />
      </Suspense>
    </AdminGuard>
  )
}
