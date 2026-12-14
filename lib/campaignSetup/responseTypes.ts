/**
 * Create campaign: the response type picks which campaign tasks Create makes
 * (Luke, 14 Dec 2026: "simple, middle and full response"). Pure, browser safe:
 * the screen lists the tasks from here and the server seeds the same set.
 * Every type keeps the profile name "Campaign", so seeded tasks keep their
 * source and stay idempotent.
 */
import { CAMPAIGN_PROFILE, type CampaignSeedProfile } from "@/lib/codex/seedProfile"

export const RESPONSE_TYPES = ["simple", "standard", "full"] as const
export type ResponseType = (typeof RESPONSE_TYPES)[number]
export const DEFAULT_RESPONSE_TYPE: ResponseType = "full"

/** Profile rows each type leaves out. Full makes every row (the set made before 14 Dec). */
const LEFT_OUT: Record<ResponseType, readonly string[]> = {
  simple: ["Issue media briefs", "Collate publisher responses", "Client plan presentation", "PCA"],
  standard: ["Client plan presentation"],
  full: [],
}

export const RESPONSE_TYPE_LABEL: Record<ResponseType, string> = {
  simple: "Simple",
  standard: "Standard",
  full: "Full response",
}

export const RESPONSE_TYPE_HINT: Record<ResponseType, string> = {
  simple: "A booking, extension or repeat: no partner briefs and no presentation.",
  standard: "Partner briefs and responses, plan sent to the client without a presentation.",
  full: "Partner briefs and responses, then a plan presentation to the client.",
}

export function isResponseType(v: unknown): v is ResponseType {
  return typeof v === "string" && (RESPONSE_TYPES as readonly string[]).includes(v)
}

export function profileForResponseType(type: ResponseType): CampaignSeedProfile {
  const out = new Set(LEFT_OUT[type])
  return { name: CAMPAIGN_PROFILE.name, tasks: CAMPAIGN_PROFILE.tasks.filter((t) => !out.has(t.label)) }
}
