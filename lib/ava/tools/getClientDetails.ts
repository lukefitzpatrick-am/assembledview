import type AvaTool from "./types"
import { getCachedClients } from "@/lib/finance/xanoReferenceCache"
import { getClientDisplayName, slugifyClientNameForUrl } from "@/lib/clients/slug"
import { listActivePlatformAccounts } from "@/lib/clients/platformAccountsRepo"
import { getAvaDb, isAvaDbConfigured } from "@/db/avaClient"
import { listClientFeeRateChanges } from "@/lib/data/clientFeeRates"
import { isMarkerApplied } from "@/lib/db/markers"
import { isFeatureOn } from "@/lib/features/server"
import { CLIENT_FEE_RATE_CHANGES_KEY, type ClientFeeRateChange } from "@/lib/finance/clientFeeChannels"
import { summariseClientDetails, type ClientSummaryPlatformAccount } from "./summaries"
import {
  asRecord,
  asString,
  jsonContent,
  resolveScopedClientSlug,
  truncateText,
} from "./helpers"

export { summariseClientDetails } from "./summaries"

/** Migration 0125: ava_readonly SELECT plus an ava_read policy on client_fee_rates. */
export const AVA_CLIENT_FEE_RATES_MARKER = "0125_ava_client_fee_rates_read"

/**
 * C-384: the client's dated fee rate changes, read as ava_readonly, when the
 * switch client_fee_rate_history is on, migration 0125 has run and the Ava
 * connection is set. Otherwise null: Ava quotes the clients columns, as before.
 * A failed read throws (the tool fails): never a stale rate.
 */
export async function avaClientFeeRateChanges(clientId: number): Promise<ClientFeeRateChange[] | null> {
  if (!isAvaDbConfigured()) return null
  if (!(await isFeatureOn("client_fee_rate_history"))) return null
  if (!(await isMarkerApplied(AVA_CLIENT_FEE_RATES_MARKER))) return null
  return (await listClientFeeRateChanges([clientId], getAvaDb())).get(clientId) ?? []
}

export const getClientDetailsTool: AvaTool = {
  definition: {
    name: "get_client_details",
    description:
      "Look up a client by slug or name. Returns display name, brand colour, fee fields, and which platform account types (meta_ads, meta_page, google_ads, ...) are linked. Use when the user asks about a client's fees, platform setup, or profile.",
    input_schema: {
      type: "object",
      properties: {
        clientSlug: {
          type: "string",
          description: "Client URL slug or display name. Defaults to page context clientSlug.",
        },
      },
      required: [],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    const args = asRecord(input)
    const scoped = resolveScopedClientSlug(context, asString(args.clientSlug))
    if (!scoped.ok) return { content: scoped.error, isError: true }
    if (!scoped.slug) {
      return {
        content: "clientSlug is required (pass it or open a page with a client in context).",
        isError: true,
      }
    }

    try {
      const clients = await getCachedClients()
      const want = slugifyClientNameForUrl(scoped.slug)
      const match = clients.find((row) => {
        const name = getClientDisplayName(row)
        return slugifyClientNameForUrl(name) === want
      })
      if (!match) {
        return { content: `No client found for "${scoped.slug}".`, isError: false }
      }
      const clientId = Number((match as Record<string, unknown>).id)
      let accounts: ClientSummaryPlatformAccount[] | null = null
      if (Number.isInteger(clientId) && clientId > 0) {
        try {
          accounts = await listActivePlatformAccounts(clientId)
        } catch {
          accounts = null
        }
      }
      let row = match as Record<string, unknown>
      if (Number.isInteger(clientId) && clientId > 0) {
        const changes = await avaClientFeeRateChanges(clientId)
        if (changes) row = { ...row, [CLIENT_FEE_RATE_CHANGES_KEY]: changes }
      }
      return {
        content: jsonContent({
          client: summariseClientDetails(row, accounts),
          note: truncateText(
            "Fee values are percentages where set; platformIdsPopulated is y/n per platform account type, from the client's platform accounts.",
          ),
        }),
        isError: false,
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      return { content: `Failed to load client details: ${message}`, isError: true }
    }
  },
}
