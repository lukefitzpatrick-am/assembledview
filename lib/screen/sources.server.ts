/**
 * Wall screen reads (wall screen D1). The published cut only
 * (PUBLISHED_VERSION_JOIN_SQL: pointer AND stamp, never max(version_number)
 * or campaign_status), test clients left out, cancelled plans left out.
 * Selects no money column.
 */
import "server-only"

import { sql } from "drizzle-orm"

import type { Db } from "@/db"
import { PUBLISHED_VERSION_JOIN_SQL } from "@/lib/mediaplan/publishedVersionGuard"
import { UPCOMING_WINDOW_DAYS, type ScreenCampaignRow } from "@/lib/screen/buildSnapshot"
import type { OptimisationDayRow } from "@/lib/screen/optimisations"
import type { ScreenPacing } from "@/lib/screen/types"
import { rowsOf } from "@/lib/xero/dbRows"

type Exec = Pick<Db, "execute">

/** A pacing snapshot older than this many days is not shown. */
const PACING_MAX_AGE_DAYS = 3

/** Published plans whose dates touch today to today + 30 (Melbourne `today`). */
export async function readScreenCampaigns(db: Exec, today: string): Promise<ScreenCampaignRow[]> {
  const rows = rowsOf<{
    mba_number: string
    client_name: string | null
    campaign_name: string | null
    start_date: string | null
    end_date: string | null
    channels: string[] | null
  }>(
    await db.execute(sql`
      SELECT m.mba_number,
        coalesce(nullif(btrim(c.mp_client_name), ''), nullif(btrim(m.mp_client_name), '')) AS client_name,
        v.campaign_name,
        v.campaign_start_date::text AS start_date,
        v.campaign_end_date::text AS end_date,
        array_remove(array_agg(DISTINCT li.channel::text), NULL) AS channels
      FROM media_plan_masters m
      JOIN media_plan_versions v ON ${sql.raw(PUBLISHED_VERSION_JOIN_SQL)}
      LEFT JOIN clients c ON c.id = m.client_id
      LEFT JOIN line_items li ON li.version_id = v.id
      WHERE NOT coalesce(c.is_test_client, false)
        AND lower(btrim(coalesce(v.campaign_status, ''))) NOT IN ('cancelled', 'canceled')
        AND v.campaign_start_date <= (${today}::date + ${UPCOMING_WINDOW_DAYS}::int)
        AND v.campaign_end_date >= ${today}::date
      GROUP BY m.mba_number, c.mp_client_name, m.mp_client_name, v.campaign_name, v.campaign_start_date, v.campaign_end_date
    `),
  )
  return rows.map((r) => ({
    mbaNumber: r.mba_number,
    clientName: r.client_name,
    campaignName: r.campaign_name,
    startDate: r.start_date,
    endDate: r.end_date,
    channels: Array.isArray(r.channels) ? r.channels : [],
  }))
}

/**
 * Distinct publisher text on line items of plans live today. `line_items.publisher`
 * is free text, so this is a count of distinct names, not of `publishers.id`
 * (wall screen discovery, open item).
 */
export async function readLivePublishers(db: Exec, today: string): Promise<string[]> {
  const rows = rowsOf<{ publisher: string }>(
    await db.execute(sql`
      SELECT DISTINCT btrim(li.publisher) AS publisher
      FROM media_plan_masters m
      JOIN media_plan_versions v ON ${sql.raw(PUBLISHED_VERSION_JOIN_SQL)}
      LEFT JOIN clients c ON c.id = m.client_id
      JOIN line_items li ON li.version_id = v.id
      WHERE NOT coalesce(c.is_test_client, false)
        AND lower(btrim(coalesce(v.campaign_status, ''))) NOT IN ('cancelled', 'canceled')
        AND v.campaign_start_date <= ${today}::date
        AND v.campaign_end_date >= ${today}::date
        AND nullif(btrim(li.publisher), '') IS NOT NULL
    `),
  )
  return rows.map((r) => r.publisher)
}

/** Postgres 42P01 (undefined table), on the error or the driver error Drizzle wraps. */
export function isMissingTable(err: unknown): boolean {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null
  return e?.code === "42P01" || e?.cause?.code === "42P01"
}

/**
 * Campaign counts from the newest all-clients, live-only pacing portfolio
 * snapshot. That portfolio is built by lib/pacing/portfolio and does not
 * filter test clients, so these counts can include them (INVARIANTS, wall screen).
 */
export async function readScreenPacing(db: Exec, today: string): Promise<ScreenPacing | null> {
  try {
    const [row] = rowsOf<{ as_of_date: string; counts: Record<string, unknown> | null }>(
      await db.execute(sql`
        SELECT as_of_date::text AS as_of_date, counts
        FROM pacing_portfolio_snapshots
        WHERE scope_key = 'all' AND live_only = true
          AND as_of_date >= (${today}::date - ${PACING_MAX_AGE_DAYS}::int)
        ORDER BY as_of_date DESC
        LIMIT 1
      `),
    )
    if (!row) return null
    const n = (k: string) => {
      const v = Number(row.counts?.[k])
      return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0
    }
    return {
      asOfDate: row.as_of_date,
      live: n("live"),
      onTrack: n("on_track"),
      ahead: n("ahead"),
      behind: n("behind"),
      overPacing: n("over_pacing"),
    }
  } catch (err) {
    if (isMissingTable(err)) return null
    throw err
  }
}

/**
 * Optimisation day rows for the last 30 days (D4, 0156). Null before 0156 is
 * applied, so the screen runs on 0155 alone.
 */
export async function readOptimisationDays(db: Exec, today: string): Promise<OptimisationDayRow[] | null> {
  try {
    return rowsOf<{ day: string; platform: OptimisationDayRow["platform"]; account_id: string; account_name: string; human_changes: number }>(
      await db.execute(sql`
        SELECT to_char(day, 'YYYY-MM-DD') AS day, platform, account_id, account_name, human_changes
        FROM public.screen_optimisation_days
        WHERE day BETWEEN (${today}::date - 30) AND ${today}::date
      `),
    ).map((r) => ({
      day: r.day,
      platform: r.platform,
      accountId: r.account_id,
      accountName: r.account_name,
      humanChanges: Number(r.human_changes),
    }))
  } catch (err) {
    if (isMissingTable(err)) return null
    throw err
  }
}
