/**
 * Campaign path phase C: the seven-step strip (Q310). Pure: the facts come in,
 * the steps come out. It reads the status and dates and the ticks; it never
 * writes a status (statuses change only through the status route, as before).
 *
 * Steps: 1 Brief, 2 Set up, 3 Plan, 4 Build, 5 Review, 6 Live, 7 Report.
 * - Done: 1 Brief confirmed tick; 2 in Teams or Teams skipped; 3 Response
 *   presented tick; 4 a plan version; 5 approved or booked (or later);
 *   6 the end date has passed on an approved or booked campaign; 7 Closed tick.
 * - Now: the step after the last done step. A step before it that is not done
 *   shows "not ticked" (it can still be ticked), or "before AV" for steps 1 to 3
 *   of a campaign made before Create campaign (no setup row).
 * - Peer reviewed is an optional tick on the latest version: no step waits on
 *   it and nothing warns without it (Q304).
 * - Report: the PCA is due 4 to 6 weeks after the end date (Q324). Close is
 *   offered once the campaign has ended (approved or booked past its end date,
 *   or a legacy Completed status), never on a campaign that never ran: that
 *   one is cancelled instead (Q297).
 */
import type { CampaignStepMark } from "@/db/schema/campaignStepMarks"
import { addDaysISO } from "@/lib/dates/civil"
import { melbourneParts } from "@/lib/dates/melbourne"
import { displayNameFromEmail } from "@/lib/email/address"
import { formatDateShort } from "@/lib/format/date"
import { resolveCampaignPhase, sydneyCivilDayFromYmd } from "@/lib/mediaplan/campaignPhase"

export const PATH_STEPS = [
  { key: "brief", label: "Brief" },
  { key: "setup", label: "Set up" },
  { key: "plan", label: "Plan" },
  { key: "build", label: "Build" },
  { key: "review", label: "Review" },
  { key: "live", label: "Live" },
  { key: "report", label: "Report" },
] as const
export type PathStepKey = (typeof PATH_STEPS)[number]["key"]
export type PathStepState = "done" | "now" | "todo" | "not_ticked" | "before_av"

export type PathMark = { step: CampaignStepMark; versionNumber: number | null; markedBy: string; markedAt: string }

export type PathFacts = {
  /** Melbourne day, YYYY-MM-DD. */
  today: string
  status: string | null
  start: string | null
  end: string | null
  /** The campaign was made by Create campaign (it has a campaign_setups row). */
  hasSetup: boolean
  teams: "ready" | "pending" | "failed" | "none"
  teamsSkipped: boolean
  /** Highest plan version number, null before the first plan. */
  latestVersion: number | null
  marks: readonly PathMark[]
}

/** A tick a person can press on this step: `on` true ticks it, false unticks it. */
export type PathAction = { mark: CampaignStepMark; on: boolean; label: string; versionNumber?: number }

export type PathStep = { key: PathStepKey; label: string; state: PathStepState; detail: string | null; actions: PathAction[] }

export type CampaignPath = {
  steps: PathStep[]
  /** 1 to 7, or null when closed or cancelled. */
  now: number | null
  cancelled: boolean
  closed: boolean
}

/** PCA window, 4 to 6 weeks after the end date (Q324). */
export const PCA_FROM_DAYS = 28
export const PCA_TO_DAYS = 42

const YMD = /^\d{4}-\d{2}-\d{2}$/
const day = (ymd: string) => formatDateShort(ymd)
const who = (m: PathMark) => `${displayNameFromEmail(m.markedBy) || m.markedBy}, ${day(melbourneParts(m.markedAt).ymd)}`

export function campaignPath(f: PathFacts): CampaignPath {
  const ymd = (v: string | null) => (v && YMD.test(v.slice(0, 10)) ? v.slice(0, 10) : null)
  const start = ymd(f.start)
  const end = ymd(f.end)
  const { phase } = resolveCampaignPhase({ status: f.status, startDate: start, endDate: end, today: sydneyCivilDayFromYmd(f.today) })
  const cancelled = phase === "cancelled"
  const mark = (step: CampaignStepMark, version: number | null = null) =>
    f.marks.find((m) => m.step === step && (version == null || m.versionNumber === version)) ?? null

  const brief = mark("brief_confirmed")
  const response = mark("response_presented")
  const peer = f.latestVersion == null ? null : mark("peer_reviewed", f.latestVersion)
  const closedMark = mark("closed")

  const done = [
    Boolean(brief),
    f.teams === "ready" || f.teamsSkipped,
    Boolean(response),
    f.latestVersion != null,
    phase === "approved" || phase === "booked" || phase === "live" || phase === "completed",
    phase === "completed",
    Boolean(closedMark),
  ]
  const closed = done[6]
  const lastDone = done.lastIndexOf(true)
  const now = closed || cancelled ? null : Math.min(lastDone + 1, 6)

  const pca = end ? `${day(addDaysISO(end, PCA_FROM_DAYS))} to ${day(addDaysISO(end, PCA_TO_DAYS))}` : null
  const teamsDetail = f.teams === "ready" ? "In Teams" : f.teamsSkipped ? "Teams skipped" : f.teams === "pending" ? "Teams pending" : f.teams === "failed" ? "Teams failed" : "Not in Teams"
  const details: (string | null)[] = [
    brief ? `Confirmed: ${who(brief)}` : null,
    teamsDetail,
    response ? `Presented: ${who(response)}` : null,
    f.latestVersion != null ? `Plan v${f.latestVersion}` : "No plan yet",
    [done[4] ? (String(f.status ?? "").trim().toLowerCase() === "booked" ? "Booked" : "Approved") : null, peer ? `Peer reviewed v${peer.versionNumber}: ${who(peer)}` : null]
      .filter(Boolean)
      .join(" · ") || null,
    phase === "live" && end ? `Live to ${day(end)}` : phase === "completed" && end ? `Ended ${day(end)}` : done[4] && start ? `Starts ${day(start)}` : null,
    closedMark ? `Closed: ${who(closedMark)}` : pca ? `PCA due ${pca}` : null,
  ]

  const toggle = (m: CampaignStepMark, isOn: boolean, onLabel: string, offLabel: string, versionNumber?: number): PathAction =>
    ({ mark: m, on: !isOn, label: isOn ? offLabel : onLabel, ...(versionNumber ? { versionNumber } : {}) })
  const actions: PathAction[][] = cancelled
    ? [[], [], [], [], [], [], []]
    : [
        [toggle("brief_confirmed", Boolean(brief), "Brief confirmed", "Untick brief confirmed")],
        [],
        [toggle("response_presented", Boolean(response), "Response presented", "Untick response presented")],
        [],
        f.latestVersion != null ? [toggle("peer_reviewed", Boolean(peer), `Peer reviewed v${f.latestVersion}`, "Untick peer review", f.latestVersion)] : [],
        [],
        closedMark ? [toggle("closed", true, "", "Reopen")] : done[5] ? [toggle("closed", false, "Close campaign", "")] : [],
      ]

  const steps = PATH_STEPS.map((s, i): PathStep => {
    let state: PathStepState
    if (done[i]) state = "done"
    else if (now === i) state = "now"
    else if (now == null || i < now) state = !f.hasSetup && i < 3 ? "before_av" : "not_ticked"
    else state = "todo"
    return { key: s.key, label: s.label, state, detail: state === "before_av" ? "Before AV" : details[i], actions: actions[i] }
  })
  return { steps, now: now == null ? null : now + 1, cancelled, closed }
}

/** May this tick be saved now? Pure; the route checks it again with fresh facts. Null when allowed, else why not. */
export function markRefusal(path: CampaignPath, action: { mark: CampaignStepMark; on: boolean; versionNumber?: number }, latestVersion: number | null): string | null {
  if (path.cancelled) return "This campaign is cancelled."
  const offered = path.steps.flatMap((s) => s.actions).some((a) => a.mark === action.mark && a.on === action.on)
  if (!offered) {
    if (action.mark === "closed" && action.on) return "Close the campaign once it has ended. A campaign that never ran is cancelled instead."
    return "That tick isn't offered on this campaign now. Reload the page."
  }
  if (action.mark === "peer_reviewed" && action.versionNumber !== latestVersion) return "A newer plan version exists. Reload the page."
  return null
}
