import { round2 } from "@/lib/money"
/**
 * Scope types and their templates (scopes of work pack 3, Q213-220).
 *
 * The built-in drafts below come from `03-TEMPLATES-drafts-2026-12-09.md`
 * (NB-06 structure, prices from real Assembled files). They apply until an
 * admin saves a type in Scopes of work > Templates; every save is kept in
 * `scope_templates`. Prices not found are 0 with "Luke to set" guidance:
 * never invent one.
 */

export const SCOPE_TYPES = [
  { key: "seo", label: "SEO" },
  { key: "ai_search", label: "AI search" },
  { key: "seo_ai_search", label: "SEO and AI search" },
  { key: "digital_decode", label: "Digital Decode" },
  { key: "found_or_forgotten", label: "Found or Forgotten" },
  { key: "pilot_or_passenger", label: "Pilot or Passenger" },
  { key: "organic_social", label: "Organic social" },
  { key: "influencer", label: "Influencer management" },
  { key: "other", label: "Other" },
] as const

export type ScopeType = (typeof SCOPE_TYPES)[number]["key"]

export const BILL_SHAPES = [
  { key: "retainer", label: "Monthly retainer" },
  { key: "one_off", label: "One-off project" },
  { key: "complimentary", label: "Complimentary" },
] as const

export type BillShape = (typeof BILL_SHAPES)[number]["key"]

/** Text the template prefills. The same keys as the scope's text columns. */
export const TEMPLATE_TEXT_KEYS = [
  "project_overview",
  "deliverables",
  "tasks_steps",
  "timelines",
  "responsibilities",
  "requirements",
  "assumptions",
  "exclusions",
  "payment_terms_and_conditions",
] as const

export type TemplateTextKey = (typeof TEMPLATE_TEXT_KEYS)[number]

export type ScopeTemplate = {
  description: string
  bill_shape: BillShape
  /** Suggested length in months (retainers) or 0. */
  default_months: number
  sections: Partial<Record<TemplateTextKey, string>>
  /** Short tip shown beside each section. */
  guidance: Partial<Record<TemplateTextKey, string>>
  /** Suggested fee lines, dollars ex GST, staff can change (Q216). */
  fee_lines: Array<{ description: string; cost: number }>
  /** Complimentary work: the "valued at" figure, dollars ex GST. */
  valued_at: number
  /** Which Assembled skill AVA leans on, and words to avoid. */
  ava_notes: string
}

export type StoredScopeTemplate = ScopeTemplate & {
  scope_type: ScopeType
  approved: boolean
  /** Null for a built-in draft no admin has saved yet. */
  updated_at: string | null
  updated_by: string | null
}

export const scopeTypeLabel = (key: string | null | undefined): string | null =>
  SCOPE_TYPES.find((t) => t.key === key)?.label ?? null

export const isScopeType = (v: unknown): v is ScopeType => SCOPE_TYPES.some((t) => t.key === v)
export const isBillShape = (v: unknown): v is BillShape => BILL_SHAPES.some((t) => t.key === v)

/** Invoice name for a scope's month rows: "SEO: Krabby Patty pages" when it has a type. */
export function scopeInvoiceName(scope: { scope_type?: string | null; project_name?: string | null }): string | null {
  const label = scope.scope_type && scope.scope_type !== "other" ? scopeTypeLabel(scope.scope_type) : null
  const project = String(scope.project_name ?? "").trim()
  if (!label) return project || null
  return project ? `${label}: ${project}` : label
}

// ---- Built-in drafts ------------------------------------------------------

const SHARED_ASSUMPTIONS = [
  "Access to [platforms] within 5 business days of signing.",
  "The client owns its accounts and data. We work through our manager access.",
  "Feedback within 5 business days. Two rounds of changes per deliverable.",
  "Website changes are made by the client's developer unless listed in scope.",
  "Work starts on [date] and runs for [term].",
].join("\n")

const SHARED_EXCLUSIONS = [
  "Working media spend (billed separately against an approved media plan).",
  "Creative concepts, production and copywriting beyond what is listed.",
  "Third-party tools, data and licences (passed on at cost with prior written approval).",
  "Website development, hosting and CMS changes.",
  "Legal review of claims.",
].join("\n")

const SHARED_GUIDANCE: ScopeTemplate["guidance"] = {
  project_overview: "What the client asked for, in their words (two or three sentences), then what we recommend and why.",
  deliverables: "Count things: pieces, rounds, meetings, channels. Say when each is due and what done means.",
  tasks_steps: "Name the work, not 'ongoing optimisation'. Every service here needs a fee line.",
  timelines: "Start date, term, and when each deliverable lands.",
  responsibilities: "Who does what on both sides, meetings and reporting. Two rounds of changes, never unlimited.",
  requirements: "Access and people we need from the client, with an owner for each.",
  assumptions: "Everything the price depends on. If one is wrong we re-quote.",
  exclusions: "Name what is not included. If in doubt, list it.",
  payment_terms_and_conditions: "All amounts ex GST. Keep the client's agreed payment term.",
}

const MONTHLY_TERMS = "Invoiced monthly in advance. All amounts ex GST. [Payment term as agreed with the client]."
const PROJECT_TERMS = "50% invoiced on start and 50% on delivery. All amounts ex GST. [Payment term as agreed with the client]."
const COMPLIMENTARY_TERMS = "Complimentary. No fee is charged. The value shown is for reference only."

function draft(t: Partial<ScopeTemplate> & Pick<ScopeTemplate, "description" | "bill_shape">): ScopeTemplate {
  return {
    default_months: 0,
    fee_lines: [],
    valued_at: 0,
    ava_notes: "",
    ...t,
    sections: {
      assumptions: SHARED_ASSUMPTIONS,
      exclusions: SHARED_EXCLUSIONS,
      ...t.sections,
    },
    guidance: { ...SHARED_GUIDANCE, ...t.guidance },
  }
}

const SEO_SERVICES = [
  "Technical SEO: monthly crawl and issue triage, index coverage and Search Console monitoring, structured data, page speed, developer liaison.",
  "On-page and category optimisation: titles, meta descriptions, headings, internal links, in priority order set by data.",
  "Content: [1] content brief a month (topic, target searches, structure, links); SEO review of copy the client writes. Copywriting is extra.",
  "Keyword research and search intent mapping, refreshed quarterly.",
  "Reporting: monthly report in AssembledView, quarterly review.",
].join("\n")

const AI_SEARCH_SERVICES = [
  "AI crawler access check (robots.txt and firewall rules for AI crawlers).",
  "Prompt-set tracking: [50] buying questions, run monthly across ChatGPT, Gemini and Claude; named %, named first %, cited %.",
  "Entity and structured data work so AI describes the brand correctly.",
  "Content formatted to be cited: clear answers to definitional and comparison questions.",
  "Source work: the review, comparison and retailer sites AI cites in the category.",
  "Monthly AI visibility report.",
].join("\n")

const AI_NEVER_PROMISE =
  "Never promise mentions. No single blended AI score, no AI Overview traffic numbers, no claim that an llms.txt file helps."

export const DEFAULT_SCOPE_TEMPLATES: Record<ScopeType, ScopeTemplate> = {
  seo: draft({
    description: "Monthly SEO retainer, 6 months minimum suggested. Can start with a one-off audit project.",
    bill_shape: "retainer",
    default_months: 6,
    sections: {
      project_overview: "[Where search stands today: clicks, impressions, rankings.] [What is holding it back.] [The deadline: site launch, campaign.]",
      deliverables: "Technical audit and prioritised fix list (who fixes each item: us or your developer).\nKeyword map.\n[n] content briefs a month.\nMonthly report by the 10th business day.\nQuarterly review.",
      tasks_steps: SEO_SERVICES,
      requirements: "Search Console, GA4, CMS editor access (publishing access if we are to publish), Tag Manager.\nA nominated content owner.",
      assumptions: `${SHARED_ASSUMPTIONS}\nThe client writes content from our briefs.\nThe client's developer makes template and code fixes.\nSearch engines change their rules without notice.`,
      exclusions: `${SHARED_EXCLUSIONS}\nContent writing, link buying, website build, paid search.\nGuaranteed rankings or traffic.`,
      payment_terms_and_conditions: MONTHLY_TERMS,
    },
    guidance: {
      tasks_steps: "Split every fix into 'we can do' and 'needs your developer'. Phase the work: fix, audit, then optimise. State hours a month if the client is hours-minded.",
    },
    fee_lines: [{ description: "Monthly SEO retainer", cost: 2750 }],
    ava_notes: "Lean on the assembled-seo-audit skill (seven pillars). Use the client's Search Console data in AssembledView when connected. Draft price $2,750 a month (floor $1,800); optional audit project from $3,500.",
  }),
  ai_search: draft({
    description: "Monthly AI search (AIO and GEO) retainer, 6 months suggested. Often follows a Found or Forgotten study.",
    bill_shape: "retainer",
    default_months: 6,
    sections: {
      project_overview: "[Where the brand shows in AI answers today.] [Which engines matter.] [What buyers ask.]",
      deliverables: "Baseline AI visibility report.\nPrompt set agreed with the client.\nMonthly tracking report.\nQuarterly review with a fix list.",
      tasks_steps: AI_SEARCH_SERVICES,
      requirements: "CMS access.\nAccess to the brand's listings on review and comparison sites.\nA named product contact.",
      assumptions: `${SHARED_ASSUMPTIONS}\nAI engines change often and without notice.\nAnswers vary run to run, so we report ranges over several runs.`,
      exclusions: `${SHARED_EXCLUSIONS}\nPaid placements in AI products.\nContent writing unless listed.\nGuaranteed mentions.`,
      payment_terms_and_conditions: MONTHLY_TERMS,
    },
    guidance: { deliverables: AI_NEVER_PROMISE, tasks_steps: AI_NEVER_PROMISE },
    fee_lines: [{ description: "Monthly AI search retainer (price: Luke to set)", cost: 0 }],
    ava_notes: "Lean on the found-or-forgotten-study skill for the method and seo-audit pillar 3 for checks. No price found: ask for the figure, never invent one.",
  }),
  seo_ai_search: draft({
    description: "One monthly retainer covering SEO and AI search, with fee lines split by service (Q223).",
    bill_shape: "retainer",
    default_months: 6,
    sections: {
      project_overview: "[Where search and AI answers stand today.] [What is holding them back.] [The deadline.]",
      deliverables: "Technical audit and prioritised fix list.\nKeyword map and agreed AI prompt set.\n[n] content briefs a month.\nOne monthly report with an AI search section, by the 10th business day.\nQuarterly review.",
      tasks_steps: `${SEO_SERVICES}\n${AI_SEARCH_SERVICES}`,
      requirements: "Search Console, GA4, CMS editor access, Tag Manager.\nAccess to review and comparison site listings.\nA nominated content owner.",
      payment_terms_and_conditions: MONTHLY_TERMS,
    },
    guidance: { tasks_steps: `Price as SEO plus an AI search line, or one fee with lines split for reporting. ${AI_NEVER_PROMISE}` },
    fee_lines: [
      { description: "SEO", cost: 2750 },
      { description: "AI search (price: Luke to set, or $0 if included)", cost: 0 },
    ],
    ava_notes: "Lean on assembled-seo-audit and found-or-forgotten-study.",
  }),
  digital_decode: draft({
    description: "The digital performance analysis: a one-off project, 2 to 4 weeks, modelled on the Humanforce Digital Decode.",
    bill_shape: "one_off",
    sections: {
      project_overview: "An audit of performance, data, governance and optimisation across [paid media, search, social, tracking and website]. It shows where spend is not turning into results, what the numbers hide, and what to do in the next 30, 90 and 180 days.\n[The questions the brief needs answered: what is wrong, what is done well, what needs improving, what we will do and how, what performance will look like, what it will cost.]",
      deliverables: "Digital Decode deck: brief on a page, what is wrong, where money leaks, what hides the truth, what is done well, what needs improving, competitors, the plan, forecast, cost.\nFix list split into 'we can do' and 'needs your team'.\nA walk-through meeting.",
      tasks_steps: "Data pull: [Google Ads, Meta, LinkedIn], GA4, Search Console, CRM stages where available, a site crawl. Last 12 months, or as agreed.\nChecks: how leads or sales are counted, costly settings, wasted spend, brand versus non-brand, markets and targeting, tracking and data quality, competitors.\nFindings sized in dollars where possible.\nA 30, 90 and 180 day plan with outcomes for each stage.\nA forecast range against 'if it runs as it does today'.",
      timelines: "2 to 4 weeks from full data access.",
      requirements: "Read access to every ad platform, GA4 and Search Console for 12 months.\nCRM lead stages if leads matter.\nPermission to crawl the site.",
      assumptions: `${SHARED_ASSUMPTIONS}\nFigures are as each platform reports them unless stated; we flag where platforms disagree.`,
      exclusions: `${SHARED_EXCLUSIONS}\nMaking the changes (that is the ongoing scope or media plan).\nNew creative and website changes.`,
      payment_terms_and_conditions: PROJECT_TERMS,
    },
    guidance: {
      deliverables: "Every number carries its source and date range. Say what is done well, not just what is wrong. Put the plan in the client's terms (accepted leads, sales), not clicks.",
      payment_terms_and_conditions: "No price found: Luke to set. Can be complimentary with a 'valued at' figure (Q217).",
    },
    fee_lines: [{ description: "Digital Decode project (price: Luke to set)", cost: 0 }],
    ava_notes: "Lean on assembled-marketing-brain and the pilot-or-passenger-review checks. Use delivery and spend from AssembledView where the client is live.",
  }),
  found_or_forgotten: draft({
    description: "AI visibility study across ChatGPT, Gemini and Claude. One-off, usually complimentary.",
    bill_shape: "complimentary",
    sections: {
      deliverables: "Full deck (about 28 slides) and an 8-page report: named %, named first %, share of voice, cited %, source map, quadrant (found, misquoted, footnote, forgotten), brand check accuracy, and next steps.",
      tasks_steps: "100 buying questions across [4] product lines.\n12 brand checks.\nChatGPT, Gemini and Claude, 5 runs each (about 1,680 answers).\nCompetitor set of 3 to 15 brands named by the client and us.\n[Optional: agentic commerce lens for retail.]",
      requirements: "Brand and product lines.\nCompetitor list.\nAny known wrong facts AI repeats.",
      exclusions: `${SHARED_EXCLUSIONS}\nFixing what the study finds (that is the AI search scope).`,
      payment_terms_and_conditions: COMPLIMENTARY_TERMS,
    },
    guidance: { payment_terms_and_conditions: "Complimentary, valued at $4,500 + GST per brand. Two brands are two studies." },
    valued_at: 4500,
    ava_notes: "Lean on the found-or-forgotten-study skill. The study leads into the AI search scope and Digital Decode.",
  }),
  pilot_or_passenger: draft({
    description: "Automation review of Google Ads and Meta. One-off, usually complimentary.",
    bill_shape: "complimentary",
    sections: {
      deliverables: "8-page report.\nDeck on request.\nA rerun offered in 6 months.",
      tasks_steps: "Review of Google Ads and Meta over 12 months.\n14 checks on spend control and visibility control.\nA Pilot Score.\nSix fixes.",
      requirements: "Read access to Google Ads and Meta Ads Manager, 12 months of data.",
      payment_terms_and_conditions: COMPLIMENTARY_TERMS,
    },
    guidance: {
      requirements: "Always state the access needed up front.",
      payment_terms_and_conditions: "No value set yet: Luke to set. Never invent one.",
    },
    ava_notes: "Lean on the pilot-or-passenger-review skill. Leads into Digital Decode or a media scope.",
  }),
  organic_social: draft({
    description: "Monthly organic social retainer, 12 months, then rolling with 30 days' notice.",
    bill_shape: "retainer",
    default_months: 12,
    sections: {
      deliverables: "Monthly content calendar.\n[2] posts a week as the baseline, up to [one a day] in key periods.\n[n] content edits a month.\nMonthly organic report by the 10th of the following month.",
      tasks_steps: "Channels: [Facebook, Instagram, TikTok].\nMonthly content calendar tied to campaign goals, key dates and the assets available.\nScheduling and publishing on every channel.\nContent edits from the client's existing library (cut-downs, Reels, carousels, CTAs on images).",
      timelines: "Scheduled posts approved 1 to 2 weeks ahead.\nUrgent image posts within 1 business day; urgent video edits within 2 business days.\n12 months, then rolling with 30 days' notice.",
      requirements: "Admin access to Meta Business Manager and other channels.\nThe photo and video library.\nApprovals within the agreed turnaround.",
      exclusions: `${SHARED_EXCLUSIONS}\nCommunity management (replying to comments and DMs) unless listed.\nShoots and photography.\nPaid media spend.\nInfluencer fees.`,
      payment_terms_and_conditions: MONTHLY_TERMS,
    },
    guidance: {
      exclusions: "Say plainly whether community management is in or out. It is the most common dispute.",
      deliverables: "Count posts and edits per month. Keep paid social as a separate fee line or scope.",
    },
    fee_lines: [{ description: "Organic social management", cost: 3000 }],
    ava_notes: "Lean on assembled-meta-copy for tone; read the client's live plans for key dates. Draft price $3,000 a month (floor $1,800); content production from $1,200.",
  }),
  influencer: draft({
    description: "Influencer management: a one-off campaign, or a monthly retainer for always-on programs.",
    bill_shape: "one_off",
    sections: {
      deliverables: "Strategy and creator shortlist.\nSigned creator agreements.\nContent approved before posting.\nCampaign report [4] weeks after the last post.",
      tasks_steps: "Strategy: goals, audience, platforms, creator tiers.\nCreator shortlist of [n] for approval, with audience fit and past brand work.\nBriefing, contracts and usage rights.\nContent review against the brief and the ad disclosure rules.\nWhitelisting for paid use where agreed.\nReporting: reach, engagement, clicks and sales codes, per creator.",
      assumptions: `${SHARED_ASSUMPTIONS}\nCreator fees are paid through us at cost, or by the client directly.\nThe client approves every creator and every post.`,
      exclusions: `${SHARED_EXCLUSIONS}\nCreator fees (shown separately, not in the management fee).\nProduct and shipping.\nPaid media spend to boost content.`,
      payment_terms_and_conditions: PROJECT_TERMS,
    },
    guidance: {
      tasks_steps: "Set per creator: video type, platform, length, hooks and CTAs, sizes (9:16, 4:5), usage rights period, fee. Every post carries a clear ad disclosure.",
      payment_terms_and_conditions: "Keep creator fees as separate at-cost lines, never inside the management fee.",
    },
    fee_lines: [{ description: "Influencer management fee (price: Luke to set)", cost: 0 }],
    ava_notes: "Read the client brain for brand safety rules.",
  }),
  other: draft({
    description: "One-off work that fits no type. Media management fees go on the client record, not here.",
    bill_shape: "one_off",
  }),
}

// ---- Validation (admin edits) --------------------------------------------

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "")
const money = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) && n >= 0 ? round2(n) : 0
}

/** Clean an admin's template edit. Unknown keys are dropped; nothing is invented. */
export function parseScopeTemplate(input: unknown): ScopeTemplate | null {
  if (!input || typeof input !== "object") return null
  const o = input as Record<string, unknown>
  if (!isBillShape(o.bill_shape)) return null
  const pick = (v: unknown) =>
    Object.fromEntries(
      TEMPLATE_TEXT_KEYS.map((k) => [k, str((v as Record<string, unknown> | null)?.[k], 20000)]).filter(([, t]) => t),
    )
  const feeLines = Array.isArray(o.fee_lines) ? o.fee_lines : []
  return {
    description: str(o.description, 1000),
    bill_shape: o.bill_shape,
    default_months: Math.min(60, Math.max(0, Math.floor(Number(o.default_months) || 0))),
    sections: pick(o.sections),
    guidance: pick(o.guidance),
    fee_lines: feeLines
      .slice(0, 20)
      .map((l) => ({ description: str((l as Record<string, unknown>)?.description, 300), cost: money((l as Record<string, unknown>)?.cost) }))
      .filter((l) => l.description || l.cost),
    valued_at: money(o.valued_at),
    ava_notes: str(o.ava_notes, 4000),
  }
}
