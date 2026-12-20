/**
 * The naming conventions workbook for a SAVED plan version, built on the
 * server: the AVA chat tool (generate_naming_workbook) and the publish filing
 * into the campaign's 12. Creative folder both call it. The plan page's own
 * download still builds from the live form (/api/naming/generate).
 */
import "server-only"

import type { PageContext } from "@/lib/ava/types"
import type { MEDIA_CONTAINER_ENDPOINTS } from "@/lib/api/media-containers"
import type { NamingBuild } from "@/lib/naming/carryNamingBuild"
import { extractPlanGlobals, type PlanGlobals } from "@/lib/naming/fromPlan"

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

/** Build PlanGlobals from saved containers + optional page entities. */
export function globalsFromSavedNamingPlan(
  mba: string,
  lineItems: Record<string, unknown[]>,
  pageContext?: PageContext,
): PlanGlobals {
  const first = Object.values(lineItems)
    .flat()
    .find(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object" && !Array.isArray(item)),
    )
  const entities = pageContext?.entities
  return extractPlanGlobals(
    {
      mp_client_name:
        text(entities?.clientName) ||
        text(first?.client_name) ||
        text(first?.client) ||
        text(first?.mp_client_name) ||
        text(first?.mp_clientname),
      mp_brand: text(first?.brand) || text(first?.mp_brand) || text(entities?.clientName),
      mp_campaignname:
        text(entities?.campaignName) ||
        text(first?.campaign_name) ||
        text(first?.mp_campaignname) ||
        mba,
      campaign_start_date:
        text(first?.campaign_start_date) ||
        text(first?.mp_campaigndates_start) ||
        text(first?.start_date),
      mp_campaigndates_start:
        text(first?.mp_campaigndates_start) ||
        text(first?.campaign_start_date) ||
        text(first?.start_date),
    },
    mba,
  )
}

export type SavedNamingWorkbook = {
  buffer: ArrayBuffer | Buffer
  filename: string
  version: string
  tokenPath: "ai" | "slug"
  appliedCount: number
}

/** Null when the version has no naming-relevant lines (digital, programmatic, search, social). */
export async function buildSavedNamingWorkbook(input: {
  mba: string
  versionNumber?: number
  mediaTypeFilter?: Array<keyof typeof MEDIA_CONTAINER_ENDPOINTS>
  pageContext?: PageContext
  useAva: boolean
  /** The trader's last workbook, read by `readNamingBuild` (Q803). */
  carry?: NamingBuild
}): Promise<SavedNamingWorkbook | null> {
  const { fetchAllMediaContainerLineItems } = await import("@/lib/api/media-containers")
  const { buildNamingWorkbook, namingWorkbookFilename } = await import("@/lib/naming/exportNamingWorkbook")
  const { collectTokenSources, normalizeNamingLineItems, summariseTargetingTokens } = await import("@/lib/naming/summariseTargetingTokens")
  const { suggestAvaNamingTokensWithTimeout } = await import("@/lib/naming/suggestAvaNamingTokens")

  const raw = await fetchAllMediaContainerLineItems(input.mba, input.versionNumber, input.mediaTypeFilter)
  const lineItems = normalizeNamingLineItems(raw as Record<string, unknown[] | undefined>)
  if (!Object.values(lineItems).some((rows) => Array.isArray(rows) && rows.length > 0)) return null

  const globals = globalsFromSavedNamingPlan(input.mba, lineItems, input.pageContext)
  const version = String(input.versionNumber ?? "1")
  let tokenPath: "ai" | "slug" = "slug"
  let appliedCount = 0
  let tokenOverrides = {} as Awaited<ReturnType<typeof summariseTargetingTokens>>["overrides"]
  if (input.useAva) {
    const sources = collectTokenSources(lineItems, { globals: { brand: globals.brand, campaign: globals.campaign } })
    if (sources.length > 0) {
      const summarised = await summariseTargetingTokens(sources, { suggest: (items) => suggestAvaNamingTokensWithTimeout(items) })
      tokenOverrides = summarised.overrides
      appliedCount = summarised.appliedCount
      tokenPath = summarised.usedAva ? "ai" : "slug"
    }
  }
  const workbook = await buildNamingWorkbook({ globals, lineItems, version, tokenOverrides, carry: input.carry })
  const buffer = await workbook.xlsx.writeBuffer()
  return { buffer, filename: namingWorkbookFilename(globals.mba || input.mba, version), version, tokenPath, appliedCount }
}
