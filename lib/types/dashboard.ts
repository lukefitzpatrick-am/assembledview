export interface Campaign {
  mbaNumber: string
  campaignName: string
  versionNumber: string
  /** Numeric version for edit URLs (`/mediaplans/mba/.../edit?version=`) */
  version_number: number
  budget: number
  startDate: string
  endDate: string
  mediaTypes: string[]
  /**
   * Plan `mp_client_name` from the version row already loaded for this dashboard.
   * Pacing scope uses `slugifyPlanClientName` of this, never the dashboard URL slug.
   */
  planClientName?: string
  status: 'live' | 'planning' | 'completed' | 'approved' | 'booked' | 'draft'
  /**
   * Expected spend to date from billing schedule (`lib/spend/billingScheduleExpectedToDate`),
   * same model as mediaplans API / MBA dashboard.
   */
  expectedSpendToDate?: number
  /**
   * From master `published_version_id` on the same dashboard master read.
   * `undefined` when that field was not on the master payload.
   */
  hasPublishedVersion?: boolean
}

/** Admin client hub card (metrics match tenant dashboard definitions). */
export interface ClientHubSummary {
  id: number
  slug: string
  clientName: string
  liveCampaigns: number
  totalSpend: number
  /** Client brand colour from dashboard / Xano (`brand_colour`) when available */
  brandColour?: string
  /** True when Xano has a non-empty `client_brain` (blob never sent to the grid). */
  hasClientBrain?: boolean
  /** Client code (`mbaidentifier`), lower case; matches Microsoft 365 links. */
  clientCode?: string
  /** Earliest start (YYYY-MM-DD) of a campaign in this FY that has not started yet, drafts left out (cancelled plans are not in the list). */
  nextStart?: string | null
  /** Set when the client is archived (0175); archived clients leave the list counters. */
  archivedAt?: string | null
}

/** Matches `ClientFinanceSlideOver` `finance` prop when the dashboard supplies a pre-built summary. */
type ClientDashboardFinancePayload = {
  totalBudget: number
  ytdSpend: number
  budgetByQuarter: Array<{
    quarter: string
    budget: number
    spent: number
    status: "complete" | "in-progress" | "planned"
  }>
  spendByMediaType: Array<{
    mediaType: string
    amount: number
    percentage: number
  }>
  recentTransactions?: Array<{
    id: string
    description: string
    date: string
    amount: number
    type: "expense" | "credit" | "adjustment"
  }>
  outstandingInvoices?: {
    count: number
    totalAmount: number
    nextInvoiceDate?: string
    paymentStatus?: "on-track" | "overdue" | "due-soon"
  }
}

export interface ClientDashboardData {
  clientName: string
  brandColour?: string
  /** Raw Xano client row for `EditClientForm` / client details modal (merged in by pages when available). */
  clientRecord?: Record<string, unknown> | null
  /** Optional logo URL for hero (merged in by pages when available). */
  clientLogo?: string | null
  /** Optional finance modal payload; when omitted, the dashboard page derives a summary from campaigns. */
  finance?: ClientDashboardFinancePayload
  liveCampaigns: number
  totalCampaignsYTD: number
  spendPast30Days: number
  totalSpend: number
  /** One row per MBA (all statuses) — source for client creative picker, etc. */
  allCampaigns: Campaign[]
  liveCampaignsList: Campaign[]
  planningCampaignsList: Campaign[]
  completedCampaignsList: Campaign[]
  spendByMediaType: Array<{
    mediaType: string
    amount: number
    percentage: number
  }>
  spendByCampaign: Array<{
    campaignName: string
    mbaNumber: string
    amount: number
    percentage: number
  }>
  monthlySpend: Array<{
    month: string
    data: Array<{
      mediaType: string
      amount: number
    }>
  }>
  monthlySpendByCampaign: Array<{
    month: string
    data: Array<{
      campaignName: string
      /** The campaign's MBA: names can repeat, so per-campaign lookups key on this. Absent on an older payload. */
      mbaNumber?: string
      amount: number
      /** Platform-channel slice of `amount`. Absent on an older payload. */
      platformAmount?: number
    }>
  }>
  /** Australian FY start years with spend on any selected version (descending). */
  availableFinancialYears?: number[]
  /** FY start year used for spend chart aggregation. */
  selectedFinancialYear?: number
}

export interface GlobalMonthlyClientSpend {
  month: string
  data: Array<{
    client: string
    amount: number
  }>
}

export interface Client {
  id: string
  name: string
  slug: string
  createdAt: string
  updatedAt: string
  brandColour?: string
}

