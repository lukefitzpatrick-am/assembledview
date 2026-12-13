import "server-only"

import { listActivePlatformAccounts } from "@/lib/clients/platformAccountsRepo"
import { clientIdForMba } from "@/lib/pacing/relabel/match/load"

import { MetaGraphError, metaGetList, metaGetObject } from "./graph.server"
import {
  checkMetaSettings,
  nameIsForPlan,
  type MetaAccount,
  type MetaAd,
  type MetaAdSet,
  type MetaCampaign,
  type MetaSettingsAccountResult,
  type MetaSettingsCheckResponse,
  type MetaSettingsResult,
} from "./settingsCheck"

const AD_SET_FIELDS = "id,name,campaign_id,effective_status,attribution_spec,targeting"
const AD_FIELDS =
  "id,name,adset_id,effective_status,creative{id,url_tags,object_story_spec,asset_feed_spec,degrees_of_freedom_spec}"

async function checkAccount(token: string, accountRef: string, mbaNumber: string): Promise<MetaSettingsResult> {
  const act = `act_${accountRef}`
  // Meta's name filter; the pure check re-reads names with the line id rules.
  const byName = { filtering: JSON.stringify([{ field: "name", operator: "CONTAIN", value: mbaNumber }]) }
  let truncated = false
  const list = async <T>(edge: string, params: Record<string, string>) => {
    const r = await metaGetList<T>(token, `${act}/${edge}`, params)
    truncated ||= r.truncated
    return r.items
  }
  // Meta's filter takes an id list; keep each query string short.
  const listIn = async <T>(edge: string, fields: string, field: string, ids: string[]) =>
    (
      await Promise.all(
        chunks(ids, 50).map((part) =>
          list<T>(edge, { fields, filtering: JSON.stringify([{ field, operator: "IN", value: part }]) }),
        ),
      )
    ).flat()

  const [account, namedCampaigns, namedAdSets] = await Promise.all([
    metaGetObject<MetaAccount>(token, act, { fields: "id,name,currency" }),
    list<MetaCampaign>("campaigns", { fields: "id,name,effective_status", ...byName }),
    list<MetaAdSet>("adsets", { fields: AD_SET_FIELDS, ...byName }),
  ])
  const campaigns = namedCampaigns.filter((c) => nameIsForPlan(c.name, mbaNumber))
  // Ad sets under a plan campaign whose own names lack the MBA.
  const underCampaigns = await listIn<MetaAdSet>("adsets", AD_SET_FIELDS, "campaign.id", campaigns.map((c) => c.id))
  const adSets = [...new Map([...namedAdSets, ...underCampaigns].map((a) => [a.id, a])).values()].filter(
    (a) => nameIsForPlan(a.name, mbaNumber) || campaigns.some((c) => c.id === a.campaign_id),
  )
  const ads = await listIn<MetaAd>("ads", AD_FIELDS, "adset.id", adSets.map((a) => a.id))
  return { ...checkMetaSettings({ mbaNumber, account, campaigns, adSets, ads }), truncated }
}

function chunks<T>(xs: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size))
  return out
}

/** Read every active Meta ad account on the plan's client and check the plan's items. Read only. */
export async function runMetaSettingsCheck(token: string, mbaNumber: string): Promise<MetaSettingsCheckResponse> {
  const base = { mbaNumber, checkedAt: new Date().toISOString(), accounts: [] }
  const clientId = await clientIdForMba(mbaNumber)
  if (clientId == null) return { ...base, missing: "client" }
  const refs = (await listActivePlatformAccounts(clientId)).filter((a) => a.platform === "meta_ads").map((a) => a.accountRef)
  if (!refs.length) return { ...base, missing: "meta_account" }

  const accounts = await Promise.all(
    refs.map(async (accountRef): Promise<MetaSettingsAccountResult> => {
      try {
        return { accountRef, ok: true, result: await checkAccount(token, accountRef, mbaNumber) }
      } catch (err) {
        // A client owned account can be refused until the app has advanced ads_read (C-640).
        const error =
          err instanceof MetaGraphError
            ? `Meta said: ${err.message}${err.code != null ? ` (code ${err.code})` : ""}`
            : "Could not reach Meta"
        if (!(err instanceof MetaGraphError)) console.error("[meta-settings-check] account failed", accountRef, err)
        return { accountRef, ok: false, error }
      }
    }),
  )
  return { ...base, missing: null, accounts }
}
