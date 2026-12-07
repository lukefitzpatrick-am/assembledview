/**
 * D5 step 2 (Luke, 7 Dec: warn, never block): checks on one generated name,
 * written into the workbook's Check column. Empty means the name is fine.
 */
import { parseLineId, publishedLineIdInName } from "@/lib/mediaplan/lineIdInName"

/**
 * Name length limits. CM360 is from Google's CM360 limits page (placement 512,
 * campaign 255, checked 7 Dec 2026).
 * shortcut: every other platform uses 255, the lowest common limit we could
 * confirm (Google Ads 255 or 256); replace when each platform's limit is checked.
 */
const DEFAULT_NAME_LIMIT = 255
const NAME_LIMITS: Record<string, Partial<Record<string, number>>> = {
  cm360: { placement: 512, campaign: 255 },
}

export function nameLimit(platform: string, level: string): number {
  return NAME_LIMITS[platform]?.[level] ?? DEFAULT_NAME_LIMIT
}

export function checkGeneratedName(args: {
  name: string
  platform: string
  level: string
  isPacingGrain: boolean
  lineItemId: string | null | undefined
  planMba: string
}): string[] {
  const warnings: string[] = []
  const id = String(args.lineItemId ?? "").trim().toLowerCase()
  if (args.isPacingGrain && id) {
    // The same reading the warehouse uses (NR2), so a pass here is a match there.
    if (publishedLineIdInName(args.name, new Set([id])) !== id) {
      warnings.push(`The line id ${id} is not its own part of the name, so delivery may not match the line.`)
    }
    const mba = parseLineId(id)?.mba
    const planMba = args.planMba.trim().toLowerCase()
    if (mba && planMba && mba !== planMba) {
      warnings.push(`The line id ${id} belongs to plan ${mba}, not this plan (${planMba}).`)
    }
  }
  const limit = nameLimit(args.platform, args.level)
  if (args.name.length > limit) {
    warnings.push(`${args.name.length} characters, over the ${limit} character limit.`)
  }
  return warnings
}
