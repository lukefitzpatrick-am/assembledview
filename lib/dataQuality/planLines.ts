/** One published plan line for the Sources link pickers (`/api/data-quality/plan-lines`). */
export type PlanLineOption = {
  client: string
  mba: string
  campaignName: string | null
  startDate: string | null
  endDate: string | null
  lineItemId: string
  lineChannel: string
  platform: string | null
  publisher: string | null
  /** attrs.site (digital video, BVOD and so on). */
  site: string | null
  market: string | null
  buyingDemo: string | null
  buyType: string | null
  /** attrs.creative_targeting and attrs.targeting_attribute, joined. */
  targeting: string | null
}
