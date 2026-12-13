import "server-only"

import { listActivePlatformAccounts } from "@/lib/clients/platformAccountsRepo"
import { clientIdForMba } from "@/lib/pacing/relabel/match/load"

import { MetaGraphError, metaGetList, metaGetObject } from "./graph.server"
import {
  checkMetaSettings,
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
  const [account, campaigns, namedAdSets] = await Promise.all([
    metaGetObject<MetaAccount>(token, act, { fields: "id,name,currency" }),
    metaGetList<MetaCampaign>(token, `${act}/campaigns`, { fields: "id,name,effective_status", ...byName }),
    metaGetList<MetaAdSet>(token, `${act}/adsets`, { fields: AD_SET_FIELDS, ...byName }),
  ])
  // Ad sets under a plan campaign whose own names lack the MBA.
  const campaignIds = campaigns.map((c) => c.id)
  const underCampaigns = campaignIds.length
    ? await metaGetList<MetaAdSet>(token, `${act}/adsets`, {
        fields: AD_SET_FIELDS,
        filtering: JSON.stringify([{ field: "campaign.id", operator: "IN", value: campaignIds }]),
      })
    : []
  const adSets = [...new Map([...namedAdSets, ...underCampaigns].map((a) => [a.id, a])).values()]
  const ads = adSets.length
    ? await metaGetList<MetaAd>(token, `${act}/ads`, {
        fields: AD_FIELDS,
        filtering: JSON.stringify([{ field: "adset.id", operator: "IN", value: adSets.map((a) => a.id) }]),
      })
    : []
  return checkMetaSettings({ mbaNumber, account, campaigns, adSets, ads })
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
