"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

import { WebReportView } from "@/components/dashboard/web/WebReportView"
import type { WebReportResponse } from "@/lib/webReport/loadPage"

type Load = { status: "loading" } | { status: "missing" } | { status: "error" } | { status: "ready"; report: WebReportResponse }

/**
 * Web & search tab on the client hub (Q370). The same report and route as
 * /dashboard/[slug]/web, at its saved default period. Period changes and the
 * builder stay on the full report page.
 */
export function HubWebTab({ slug }: { slug: string }) {
  const [load, setLoad] = useState<Load>({ status: "loading" })
  useEffect(() => {
    let cancelled = false
    setLoad({ status: "loading" })
    fetch(`/api/dashboard/${encodeURIComponent(slug)}/web-report`, { credentials: "include" })
      .then(async (res) => {
        if (cancelled) return
        if (res.status === 404) return setLoad({ status: "missing" })
        if (!res.ok) return setLoad({ status: "error" })
        const report = (await res.json()) as WebReportResponse
        if (!cancelled) setLoad({ status: "ready", report })
      })
      .catch(() => {
        if (!cancelled) setLoad({ status: "error" })
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  const fullHref = `/dashboard/${encodeURIComponent(slug)}/web`
  const fullLink = (
    <Link href={fullHref} className="text-sm text-primary underline-offset-4 hover:underline">
      Open the full Web & search report
    </Link>
  )

  if (load.status === "loading") {
    return <p className="rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">Loading Web & search…</p>
  }
  if (load.status !== "ready") {
    return (
      <div className="space-y-2 rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">
        <p>{load.status === "missing" ? "This client has no Web & search report set up yet." : "Web & search could not be loaded."}</p>
        {fullLink}
      </div>
    )
  }
  const { report } = load
  return (
    <div className="space-y-2">
      <div className="flex justify-end">{fullLink}</div>
      <WebReportView
        slug={slug}
        clientName={report.clientName}
        period={report.defaultPeriod}
        layout={report.layout}
        data={report.data}
        connected={report.connected}
        interactivePeriod={false}
        builderHref={`/dashboard/${encodeURIComponent(slug)}/web/builder`}
      />
    </div>
  )
}
