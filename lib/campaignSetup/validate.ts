/**
 * Create campaign (phase A): the screen's fields, checked the same way in the
 * browser and again on the server. Pure, browser safe.
 */
import { folderNameProblem } from "@/lib/m365/links/folderTemplate"
import { isStaffEmail } from "@/lib/m365/links/write"
import { END_BEFORE_START_MESSAGE } from "@/lib/mediaplan/dateOrder"
import { DEFAULT_RESPONSE_TYPE, isResponseType, type ResponseType } from "./responseTypes"

/** Same cap as Set up in Teams (phase 1), so the Teams call stays inside its time limit. */
export const MAX_TEAM = 10
export const HOW_BRIEFED = ["email", "meeting", "other"] as const
export type HowBriefed = (typeof HOW_BRIEFED)[number]

export type SetupInput = {
  requestId: string
  clientId: number
  campaignName: string
  start: string
  end: string
  accountLead: string
  team: string[]
  /** Optional since 0163 (Luke, 14 Dec 2026). */
  responseDue: string | null
  /** Which campaign tasks Create makes (responseTypes.ts). */
  responseType: ResponseType
  approvalDue: string | null
  /** Dollars ex GST, or null. */
  budget: number | null
  howBriefed: HowBriefed | null
  /** Null when Set up in Teams is ticked. */
  teamsSkippedReason: string | null
  makeTasks: boolean
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isRealDay(s: string): boolean {
  if (!YMD.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

/** Why the campaign name can't be used, or null. It becomes the channel and folder name. */
export function campaignNameProblem(name: string): string | null {
  if (!name) return "Give the campaign a name."
  const p = folderNameProblem(name)
  return p ? `The campaign name ${p}, so it can't be a Teams channel or folder name.` : null
}

/**
 * Checks a Create body. `today` is the Sydney civil day (YYYY-MM-DD).
 * Returns the cleaned input or the first problem in plain words.
 */
export function parseSetupInput(body: unknown, today: string): { ok: true; value: SetupInput } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>
  const requestId = str(b.requestId)
  if (!UUID.test(requestId)) return { ok: false, error: "The screen's request id is missing. Reload the page." }
  const clientId = Number(b.clientId)
  if (!Number.isInteger(clientId) || clientId <= 0) return { ok: false, error: "Pick a client." }
  const campaignName = str(b.campaignName).replace(/\s+/g, " ")
  const nameProblem = campaignNameProblem(campaignName)
  if (nameProblem) return { ok: false, error: nameProblem }
  const start = str(b.start)
  const end = str(b.end)
  if (!isRealDay(start) || !isRealDay(end)) return { ok: false, error: "Give the start and end dates." }
  if (end < start) return { ok: false, error: END_BEFORE_START_MESSAGE }
  const accountLead = str(b.accountLead).toLowerCase()
  if (!isStaffEmail(accountLead)) return { ok: false, error: "The account lead must be an Assembled Media address." }
  const rawTeam = Array.isArray(b.team) ? b.team : []
  const team = [...new Set(rawTeam.map((t) => str(t).toLowerCase()).filter(Boolean))]
  const outside = team.filter((t) => !isStaffEmail(t))
  if (outside.length) return { ok: false, error: `Only Assembled Media staff can be on the team: ${outside.join(", ")}` }
  if (team.length > MAX_TEAM) return { ok: false, error: `Pick at most ${MAX_TEAM} people for the team.` }
  const responseDue = str(b.responseDue)
  if (responseDue && !isRealDay(responseDue)) return { ok: false, error: "The response due date isn't a real date." }
  if (responseDue && responseDue < today) return { ok: false, error: "The response due date can't be in the past." }
  const rawType = str(b.responseType).toLowerCase()
  if (rawType && !isResponseType(rawType)) return { ok: false, error: "Response type must be Simple, Standard or Full response." }
  const approvalRaw = str(b.approvalDue)
  if (approvalRaw && !isRealDay(approvalRaw)) return { ok: false, error: "The client approval date isn't a real date." }
  let budget: number | null = null
  if (b.budget !== null && b.budget !== undefined && str(String(b.budget)) !== "") {
    const n = Number(b.budget)
    if (!Number.isFinite(n) || n < 0 || n > 100_000_000) return { ok: false, error: "The budget must be a dollar amount (ex GST)." }
    budget = Math.round(n * 100) / 100
  }
  const how = str(b.howBriefed).toLowerCase()
  if (how && !(HOW_BRIEFED as readonly string[]).includes(how)) return { ok: false, error: "How briefed must be Email, Meeting or Other." }
  const teams = b.setUpTeams !== false
  const reason = str(b.teamsSkippedReason)
  if (!teams && !reason) return { ok: false, error: "Say why this campaign isn't set up in Teams." }
  if (reason.length > 500) return { ok: false, error: "Keep the reason under 500 characters." }
  return {
    ok: true,
    value: {
      requestId: requestId.toLowerCase(),
      clientId,
      campaignName,
      start,
      end,
      accountLead,
      team,
      responseDue: responseDue || null,
      responseType: rawType ? (rawType as ResponseType) : DEFAULT_RESPONSE_TYPE,
      approvalDue: approvalRaw || null,
      budget,
      howBriefed: (how || null) as HowBriefed | null,
      teamsSkippedReason: teams ? null : reason,
      makeTasks: b.makeTasks !== false,
    },
  }
}

/** Brief files the Create screen accepts (Q: pdf, docx, xlsx, pptx, msg, eml, png, jpg). */
export const BRIEF_EXTENSIONS = ["pdf", "docx", "xlsx", "pptx", "msg", "eml", "png", "jpg", "jpeg"] as const
export const BRIEF_MAX_FILES = 10
export const BRIEF_MAX_BYTES = 25 * 1024 * 1024

export function briefFileProblem(name: string, size: number): string | null {
  const ext = name.toLowerCase().split(".").pop() ?? ""
  if (!(BRIEF_EXTENSIONS as readonly string[]).includes(ext)) return `${name}: use a PDF, Word, Excel, PowerPoint, email (msg or eml) or image (png or jpg) file.`
  if (size > BRIEF_MAX_BYTES) return `${name} is over 25 MB.`
  if (size <= 0) return `${name} is empty.`
  if (folderNameProblem(name)) return `${name} has characters SharePoint won't take in a file name.`
  return null
}

/** Channel name shown on the screen before Create. Same rule as phase 1 (campaignChannelName). */
export { campaignChannelName } from "@/lib/m365/links/write"

/** Name suggested from a channel: any trailing " - <something>" dropped (only in the suggestion). */
export function suggestedCampaignName(channelName: string): string {
  const cut = channelName.replace(/\s+-\s+[^-]*$/, "").trim()
  return cut || channelName.trim()
}
