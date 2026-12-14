/**
 * Pacing "My campaigns" (Q152): campaigns the person follows plus campaigns
 * where they are the plan owner (the client's finance owner, else the
 * published version's last publisher: `PLAN_OWNER_EMAIL_SQL`, the same owner
 * the Data quality queue uses). Staff only.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { followIdentity, listFollowedMbas } from "@/lib/campaignFollows/store.server"
import { PLAN_OWNER_EMAIL_SQL } from "@/lib/dataQuality/items.server"
import { normaliseEmail } from "@/lib/email/address"
import { rowsOf } from "@/lib/xero/dbRows"

export type MyCampaigns = {
  /** MBA numbers, lower case, followed or owned. */
  mbas: string[]
  followed: number
  owned: number
  /** False before 0138 (follows table missing): owned only. */
  followsReady: boolean
}

export async function listMyCampaigns(login: string): Promise<MyCampaigns> {
  const email = normaliseEmail(login)
  const emails = [...new Set([email, await followIdentity(email)].filter(Boolean))]
  const [followed, ownedRows] = await Promise.all([
    listFollowedMbas(email),
    getDb().execute(sql`
      SELECT m.mba_number AS mba
      FROM media_plan_masters m
      -- Published plans only, on purpose: only they pace. Data quality has no such filter.
      WHERE m.published_version_id IS NOT NULL
        AND ${PLAN_OWNER_EMAIL_SQL} IN (SELECT jsonb_array_elements_text(${JSON.stringify(emails)}::jsonb))
    `),
  ])
  const owned = rowsOf<{ mba: string }>(ownedRows).map((r) => r.mba.toLowerCase())
  const mbas = new Set([...(followed ?? []).map((m) => m.toLowerCase()), ...owned])
  return { mbas: [...mbas].sort(), followed: followed?.length ?? 0, owned: owned.length, followsReady: followed !== null }
}

/**
 * Client ids of the person's campaigns (Q372, 14 Dec 2026): the sidebar lists
 * these clients under Clients. Same followed-plus-owned rule as My campaigns.
 */
export async function listMyClientIds(login: string): Promise<number[]> {
  const { mbas } = await listMyCampaigns(login)
  if (mbas.length === 0) return []
  const rows = await getDb().execute(sql`
    SELECT DISTINCT m.client_id AS id
    FROM media_plan_masters m
    WHERE m.client_id IS NOT NULL
      AND lower(m.mba_number) IN (SELECT jsonb_array_elements_text(${JSON.stringify(mbas)}::jsonb))
  `)
  return rowsOf<{ id: number | string }>(rows)
    .map((r) => Number(r.id))
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .sort((a, b) => a - b)
}
