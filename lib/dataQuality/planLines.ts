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
  market: string | null
  buyType: string | null
}
