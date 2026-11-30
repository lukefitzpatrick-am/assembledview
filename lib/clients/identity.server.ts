/**
 * UX1 item 8: loads every external link for one client, for the client hub's
 * Identity section (admin only, read only). One small read per system; a read
 * whose table is missing gives "not ready" for that row, never a broken page.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { listActivePlatformAccounts, PlatformAccountsNotReadyError } from "@/lib/clients/platformAccountsRepo"
import { isMissingRelation } from "@/lib/db/pgError"
import { rowsOf } from "@/lib/xero/dbRows"

import { buildIdentityRows, type ClientIdentityReads, type ClientIdentityRow, type IdentityRead } from "./identity"

/** The older per-platform id columns on clients, shown as "old field" (Luke, 30 Nov 2026, I2 A). */
const OLD_PLATFORM_COLUMNS: Array<[column: string, label: string]> = [
  ["idgoogleads", "Google Ads"],
  ["idmeta", "Meta"],
  ["idcm360", "CM360"],
  ["iddv360", "DV360"],
  ["idtiktok", "TikTok"],
  ["idlinkedin", "LinkedIn"],
  ["idpinterest", "Pinterest"],
  ["idquantcast", "Quantcast"],
  ["idtaboola", "Taboola"],
  ["idsnapchat", "Snapchat"],
  ["idbing", "Bing"],
  ["idvistar", "Vistar"],
  ["idga4", "GA4"],
  ["idmerchantcentre", "Merchant Centre"],
  ["idshopify", "Shopify"],
]

async function read<T>(load: () => Promise<T[]>): Promise<IdentityRead<T>> {
  try {
    return await load()
  } catch (err) {
    if (isMissingRelation(err) || err instanceof PlatformAccountsNotReadyError) return null
    throw err
  }
}

function text(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null
}

export async function loadClientIdentity(clientId: number, slug: string): Promise<ClientIdentityRow[] | null> {
  const db = getDb()
  const [clientRow] = rowsOf<Record<string, unknown>>(
    await db.execute(sql`
      SELECT mp_client_name, mbaidentifier, client_name_aliases, sharepoint_site_url, teams_group_id,
             ${sql.raw(OLD_PLATFORM_COLUMNS.map(([c]) => c).join(", "))}
      FROM clients WHERE id = ${clientId}
    `),
  )
  if (!clientRow) return null

  const [xeroContacts, platformAccounts, webReport, myHours, financeOwner] = await Promise.all([
    read(async () =>
      rowsOf<{ xero_contact_key: string; name: string | null }>(
        await db.execute(sql`
          SELECT l.xero_contact_key, c.name
          FROM xero_contact_links l
          LEFT JOIN xero_contacts c ON c.xero_contact_id = l.xero_contact_key
          WHERE l.client_id = ${clientId}
          ORDER BY c.name NULLS LAST
        `),
      ).map((r) => ({ contactId: r.xero_contact_key, name: r.name })),
    ),
    read(async () =>
      (await listActivePlatformAccounts(clientId)).map((a) => ({ platform: a.platform, accountRef: a.accountRef, label: a.label })),
    ),
    read(async () =>
      rowsOf<{ ga4_property_ref: string | null; gsc_site_ref: string | null; status: string | null }>(
        await db.execute(sql`
          SELECT ga4_property_ref, gsc_site_ref, status FROM client_web_reports WHERE client_id = ${clientId}
        `),
      ).map((r) => ({ ga4: r.ga4_property_ref, gsc: r.gsc_site_ref, status: r.status })),
    ),
    read(async () =>
      rowsOf<{ kind: string; myhours_name: string | null; myhours_id: string }>(
        await db.execute(sql`
          SELECT kind, myhours_name, myhours_id FROM myhours_links WHERE client_id = ${clientId} ORDER BY kind, myhours_name
        `),
      ).map((r) => ({ kind: r.kind, name: r.myhours_name, id: r.myhours_id })),
    ),
    read(async () =>
      rowsOf<{ name: string | null; email: string | null }>(
        await db.execute(sql`
          SELECT t.name, t.email FROM client_finance_owners f
          LEFT JOIN team_members t ON t.id = f.team_member_id
          WHERE f.client_id = ${clientId} AND f.team_member_id IS NOT NULL
        `),
      ),
    ),
  ])

  const aliases = Array.isArray(clientRow.client_name_aliases)
    ? clientRow.client_name_aliases.map(text).filter((a): a is string => a !== null)
    : []
  const reads: ClientIdentityReads = {
    slug,
    record: {
      name: text(clientRow.mp_client_name),
      mbaIdentifier: text(clientRow.mbaidentifier),
      aliases,
      sharepointSiteUrl: text(clientRow.sharepoint_site_url),
      teamsGroupId: text(clientRow.teams_group_id),
      oldPlatformIds: OLD_PLATFORM_COLUMNS.flatMap(([column, label]) => {
        const value = text(clientRow[column])
        return value ? [{ label, value }] : []
      }),
    },
    xeroContacts,
    platformAccounts,
    webReport,
    myHours,
    financeOwner,
  }
  return buildIdentityRows(reads)
}
