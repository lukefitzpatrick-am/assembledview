import "server-only"

import { fetchXanoClientRowByUrlSlug } from "@/lib/clients/fetchClientRowByUrlSlug"
import {
  trafficChannelOf,
  type MediaResultsResponse,
  type TrafficChannel,
} from "@/lib/clients/mediaResults"
import { querySnowflake } from "@/lib/snowflake/query"
import { loadReportAccounts } from "@/lib/webReport/loadPage"
import { listKpis } from "@/lib/webReport/kpis/repo"
import { readKpiActuals } from "@/lib/webReport/kpis/warehouse"
import type { DateWindow } from "@/lib/webReport/periods"
import { dateOnly, field, isMissingMartView, num, text } from "@/lib/webReport/rows"
import type { WarehouseQuery } from "@/lib/webReport/types"

/** Sessions and key events by month and GA4 source / medium. Key events have no source split beyond this view. */
const TRAFFIC_SQL = `
SELECT DATE_TRUNC('month', date) AS month, session_source, session_medium,
  SUM(sessions) AS sessions, SUM(key_events) AS key_events
FROM ASSEMBLEDVIEW.MART.V_GA4_SOURCE_MEDIUM_DAILY
WHERE property_id = ?
  AND date BETWEEN ? AND ?
GROUP BY 1, 2, 3
`

async function snowflakeQuery(sql: string, binds: unknown[]) {
  return (await querySnowflake<Record<string, unknown>>(sql, binds, { label: "client-hub-results" })) ?? []
}

/** Client id from the hub slug, without the full dashboard read. */
export async function clientIdForSlug(slug: string): Promise<number | null> {
  const row = await fetchXanoClientRowByUrlSlug(slug)
  const raw = row?.id ?? row?.clients_id
  const id = typeof raw === "number" ? raw : Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

/** Monthly traffic per channel. Exported for tests with an injected query. */
export function trafficRows(rows: Record<string, unknown>[]): MediaResultsResponse["ga4"]["rows"] {
  const totals = new Map<string, { month: string; channel: TrafficChannel; sessions: number; keyEvents: number }>()
  for (const row of rows) {
    const day = dateOnly(field(row, "month"))
    if (!day) continue
    const month = `${day.slice(0, 7)}-01`
    const channel = trafficChannelOf(text(field(row, "session_source")), text(field(row, "session_medium")))
    const key = `${month}|${channel}`
    const item = totals.get(key) ?? { month, channel, sessions: 0, keyEvents: 0 }
    item.sessions += num(field(row, "sessions")) ?? 0
    item.keyEvents += num(field(row, "key_events")) ?? 0
    totals.set(key, item)
  }
  return [...totals.values()]
}

/**
 * Media and results for the client hub (Q370-Q376). Results are the first
 * active Web & search KPI with a target, else GA4 sessions. Fails soft: a
 * failed warehouse read shows no results, never made-up ones.
 */
export async function loadMediaResults(input: {
  clientId: number
  window: DateWindow
  query?: WarehouseQuery
}): Promise<MediaResultsResponse> {
  const query = input.query ?? snowflakeQuery
  const accounts = await loadReportAccounts(input.clientId)
  const empty: MediaResultsResponse = { results: null, ga4: { connected: accounts.ga4PropertyId != null, rows: [] } }
  if (!accounts.ga4PropertyId && !accounts.gscSite) return empty

  let traffic: MediaResultsResponse["ga4"]["rows"] = []
  let trafficRead = false
  if (accounts.ga4PropertyId) {
    try {
      traffic = trafficRows(await query(TRAFFIC_SQL, [accounts.ga4PropertyId, input.window.from, input.window.to]))
      trafficRead = true
    } catch (err) {
      if (isMissingMartView(err, "v_ga4_")) console.warn("[client-hub] GA4 source / medium view is not available")
      else console.error("[client-hub] GA4 traffic read failed", err)
    }
  }

  let kpi = null as Awaited<ReturnType<typeof listKpis>>[number] | null
  try {
    kpi = (await listKpis(input.clientId)).find((item) => item.active && item.targets.length > 0) ?? null
  } catch (err) {
    console.error("[client-hub] KPI list read failed", err)
  }

  if (kpi) {
    const [actual] = await readKpiActuals({
      kpis: [kpi],
      window: input.window,
      ga4PropertyId: accounts.ga4PropertyId,
      gscSite: accounts.gscSite,
      query: input.query,
    })
    const actualByMonth = new Map((actual?.months ?? []).map((row) => [row.month, row.actual]))
    const targetByMonth = new Map(kpi.targets.map((row) => [row.month, row.target]))
    const months = [...new Set([...actualByMonth.keys(), ...targetByMonth.keys()])]
      .filter((month) => month >= `${input.window.from.slice(0, 7)}-01` && month <= input.window.to)
      .sort()
      .map((month) => ({
        month,
        actual: actual?.total == null ? null : (actualByMonth.get(month) ?? 0),
        target: targetByMonth.get(month) ?? null,
      }))
    return { results: { label: kpi.label, kind: "kpi", months }, ga4: { connected: trafficRead, rows: traffic } }
  }

  if (!trafficRead) return empty
  const sessions = new Map<string, number>()
  for (const row of traffic) sessions.set(row.month, (sessions.get(row.month) ?? 0) + row.sessions)
  return {
    results: {
      label: "Sessions",
      kind: "sessions",
      months: [...sessions.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, actual]) => ({ month, actual, target: null })),
    },
    ga4: { connected: true, rows: traffic },
  }
}
