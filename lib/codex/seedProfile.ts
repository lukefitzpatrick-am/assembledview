/**
 * The campaign task profile and its due-date maths: pure, browser safe (a
 * Codex read module), so the Create campaign screen can show the tasks Create
 * will make. seedTasks.ts writes them.
 */
import { addDaysISO } from "@/lib/dates/civil"

export type SeedDueRelativeTo = "start" | "end" | "monthEnd"

export type SeedTaskRow = {
  label: string
  dueOffset: { days: number; relativeTo: SeedDueRelativeTo }
  ownerRole: string
}

export type CampaignSeedProfile = {
  name: string
  tasks: readonly SeedTaskRow[]
}

export type ExpandedSeedRow = {
  label: string
  dueYmd: string
  ownerRole: string
  source: string
}

/** Hard-coded Campaign profile — data, not procedural code. */
export const CAMPAIGN_PROFILE: CampaignSeedProfile = {
  name: "Campaign",
  tasks: [
    {
      label: "Confirm brief and objectives",
      dueOffset: { days: -21, relativeTo: "start" },
      ownerRole: "account lead",
    },
    {
      label: "Issue media briefs",
      dueOffset: { days: -18, relativeTo: "start" },
      ownerRole: "planner",
    },
    {
      label: "Collate publisher responses",
      dueOffset: { days: -12, relativeTo: "start" },
      ownerRole: "planner",
    },
    {
      label: "Internal plan review",
      dueOffset: { days: -10, relativeTo: "start" },
      ownerRole: "account lead",
    },
    {
      label: "Client plan presentation",
      dueOffset: { days: -7, relativeTo: "start" },
      ownerRole: "account lead",
    },
    {
      label: "Issue MBA and obtain PO",
      dueOffset: { days: -5, relativeTo: "start" },
      ownerRole: "account lead",
    },
    {
      label: "Issue IOs and file confirms",
      dueOffset: { days: -3, relativeTo: "start" },
      ownerRole: "implementation",
    },
    {
      label: "Apply naming conventions",
      dueOffset: { days: -2, relativeTo: "start" },
      ownerRole: "implementation",
    },
    {
      label: "Traffic creative and QA",
      dueOffset: { days: -1, relativeTo: "start" },
      ownerRole: "implementation",
    },
    {
      label: "Go-live check",
      dueOffset: { days: 0, relativeTo: "start" },
      ownerRole: "implementation",
    },
    {
      label: "Monthly report",
      dueOffset: { days: 0, relativeTo: "monthEnd" },
      ownerRole: "account lead",
    },
    {
      label: "PCA",
      dueOffset: { days: 10, relativeTo: "end" },
      ownerRole: "account lead",
    },
    {
      label: "Finance reconciliation",
      dueOffset: { days: 14, relativeTo: "end" },
      ownerRole: "finance",
    },
  ],
}

/** Rows done before the response goes to the client; dated from responseDue when given. */
export const PRE_RESPONSE_LABELS: ReadonlySet<string> = new Set([
  "Confirm brief and objectives",
  "Issue media briefs",
  "Collate publisher responses",
  "Internal plan review",
  "Client plan presentation",
])
/** Client plan presentation's start offset: the anchor that moves to the response date. */
const PRESENTATION_OFFSET = -7

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function lastCivilDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Last civil day of each Sydney month from start month through end month inclusive. */
export function eachMonthEndYmd(startYmd: string, endYmd: string): string[] {
  const [sy, sm] = startYmd.split("-").map(Number)
  const [ey, em] = endYmd.split("-").map(Number)
  if (!sy || !sm || !ey || !em) return []

  const out: string[] = []
  let y = sy
  let m = sm
  while (y < ey || (y === ey && m <= em)) {
    const last = lastCivilDayOfMonth(y, m)
    out.push(`${y}-${pad2(m)}-${pad2(last)}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

function profileSource(name: string): string {
  return `profile:${name}`
}

/**
 * Expand profile rows to concrete (label, dueYmd) instances.
 * `monthEnd` rows become one task per month in the campaign flight
 * with labels `Monthly report — YYYY-MM`.
 */
export function expandSeedDueDates(args: {
  profile: CampaignSeedProfile
  campaignStart: string
  campaignEnd: string
  responseDue?: string | null
}): ExpandedSeedRow[] {
  const source = profileSource(args.profile.name)
  const start = args.campaignStart.trim()
  const end = args.campaignEnd.trim()
  const out: ExpandedSeedRow[] = []

  for (const row of args.profile.tasks) {
    const { days, relativeTo } = row.dueOffset
    if (relativeTo === "monthEnd") {
      for (const monthEnd of eachMonthEndYmd(start, end)) {
        const dueYmd = addDaysISO(monthEnd, days)
        const ym = monthEnd.slice(0, 7)
        out.push({
          label: `${row.label} — ${ym}`,
          dueYmd,
          ownerRole: row.ownerRole,
          source,
        })
      }
      continue
    }
    const responseDue = args.responseDue?.trim()
    if (responseDue && relativeTo === "start" && PRE_RESPONSE_LABELS.has(row.label)) {
      // Same spacing and order as the profile, shifted so the last one
      // (Client plan presentation) falls on the response due date.
      out.push({ label: row.label, dueYmd: addDaysISO(responseDue, days - PRESENTATION_OFFSET), ownerRole: row.ownerRole, source })
      continue
    }
    const anchor = relativeTo === "start" ? start : end
    out.push({
      label: row.label,
      dueYmd: addDaysISO(anchor, days),
      ownerRole: row.ownerRole,
      source,
    })
  }
  return out
}
