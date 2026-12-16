/**
 * Pacing "My campaigns" (Q152): campaigns the person follows plus campaigns
 * where they are the plan owner (the client's finance owner, else the
 * published version's last publisher: `PLAN_OWNER_EMAIL_SQL`, the same owner
 * the Data quality queue uses), plus every other published campaign of
 * those clients (Luke, 14 Dec: "all campaigns, for my clients"). Staff only.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { followIdentity, listFollowedMbas } from "@/lib/campaignFollows/store.server"
import { listStarredClientIds } from "@/lib/clientFollows/store.server"
import { PLAN_OWNER_EMAIL_SQL } from "@/lib/dataQuality/items.server"
import { normaliseEmail } from "@/lib/email/address"
import { rowsOf } from "@/lib/xero/dbRows"

export type MyCampaigns = {
  /** MBA numbers, lower case: followed, owned, and the rest of those clients' published campaigns. */
  mbas: string[]
  followed: number
  owned: number
  /** Campaigns added only because their client is one of the person's clients. */
  sameClient: number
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
  const direct = new Set([...(followed ?? []).map((m) => m.toLowerCase()), ...owned])
  const mbas = new Set(direct)
  if (direct.size > 0) {
    // The other published campaigns of the same clients.
    const siblingRows = await getDb().execute(sql`
      SELECT lower(s.mba_number) AS mba
      FROM media_plan_masters s
      WHERE s.published_version_id IS NOT NULL
        AND s.client_id IN (
          SELECT m.client_id FROM media_plan_masters m
          WHERE m.client_id IS NOT NULL
            AND lower(m.mba_number) IN (SELECT jsonb_array_elements_text(${JSON.stringify([...direct])}::jsonb))
        )
    `)
    for (const row of rowsOf<{ mba: string }>(siblingRows)) mbas.add(row.mba)
  }
  return {
    mbas: [...mbas].sort(),
    followed: followed?.length ?? 0,
    owned: owned.length,
    sameClient: mbas.size - direct.size,
    followsReady: followed !== null,
  }
}

/**
 * Client ids of the person's campaigns (Q372, 14 Dec 2026): the clients of
 * My campaigns. Stars are not included: see `listMyClientIds`.
 */
export async function listCampaignClientIds(login: string): Promise<number[]> {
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

/**
 * The person's clients (Q372): the clients of My campaigns plus the clients
 * they starred on the Clients list (0176, Luke 16 Dec 2026). The sidebar lists
 * these under Clients and the Clients list counts them as Following.
 */
export async function listMyClientIds(login: string): Promise<number[]> {
  const [fromCampaigns, starred] = await Promise.all([listCampaignClientIds(login), listStarredClientIds(login)])
  return [...new Set([...fromCampaigns, ...(starred ?? [])])].sort((a, b) => a - b)
}
