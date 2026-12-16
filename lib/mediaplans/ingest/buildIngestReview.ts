/**
 * Build the human review package for a publisher schedule upload (MR-4).
 */

import ExcelJS from "exceljs"
import {
  detectSheetShapes,
  type DetectedSheetShape,
} from "@/lib/mediaplans/ingest/detectShape"
import { pickBestProfile } from "@/lib/mediaplans/ingest/matchProfile"
import {
  isUnknownPublisherMatch,
  UNKNOWN_PUBLISHER_CONFIDENCE,
} from "@/lib/mediaplans/ingest/unknownPublisher"
import {
  buildUnmappedColumnSamples,
  dedupeUnmappedColumnSamples,
  runAvaColumnMappingProposals,
  type AvaColumnMappingProposal,
  type AvaMappingClient,
  type UnmappedColumnSample,
} from "@/lib/mediaplans/ingest/avaColumnMapping"
import {
  proposeLineItemsFromSheet,
  type IngestProposal,
} from "@/lib/mediaplans/ingest/proposeLineItems"
import {
  sheetIsLineItems,
  sheetRuleFor,
  unmappedHeaders,
  type PublisherProfileConfig,
} from "@/lib/mediaplans/ingest/publisherProfileConfig"
import { overlayMoneySynonyms } from "@/lib/mediaplans/ingest/moneySynonyms"
import {
  applyFieldDefaultsToProposal,
  evaluateTemplateCoverage,
  type TemplateCoverage,
} from "@/lib/mediaplans/ingest/templateCoverage"
import { attachControlledResolutions } from "@/lib/mediaplans/ingest/templateCoverage.server"
import type { LineAudit } from "@/lib/mediaplans/ingest/lineAudit"
import type { ParseReviewState } from "@/lib/mediaplans/ingest/parseReview"
import {
  proposePublisherProfileFromShapes,
  type ProposedPublisherProfile,
} from "@/lib/mediaplans/ingest/proposePublisherProfile"

export type ColumnMappingRow = {
  header: string
  mapped_to: string | null
  /** true when not in profile.column_map */
  unmapped: boolean
  /** Sheet this header was observed on (review UI key disambiguation). */
  sheetName?: string | null
}

/** Stable React key: sheet + header, with index as a backstop for repeats. */
export { ingestMappingRowKey } from "@/lib/mediaplans/ingest/avaColumnMapping"

export type IgnoredSummary = {
  sheets_skipped: string[]
  rows_unparsed: number
  /** Identifying labels from unparsed leftover rows (never a silent count). */
  rows_unparsed_labels: string[]
  columns_unmapped: string[]
  /** Human-readable counts — must be non-empty when anything was ignored. */
  spoken: string[]
}

export type MediaTypeStatus = "detected" | "ambiguous" | "unknown"

export type BuildIngestReviewOptions = {
  /** Injectable AVA mapping client (tests). Omit → no live Anthropic (API route owns that). */
  avaMappingClient?: AvaMappingClient | null
  /** When true, skip AVA entirely (deterministic-only review). */
  skipAva?: boolean
  sourceFileName?: string | null
  /** After a human catalogue pick — use this profile, never re-guess. */
  pinnedPublisherName?: string | null
  /** After a human tab pick (Q759) — parse this sheet, never re-guess. */
  pinnedSheetName?: string | null
}

/** One campaign tab the matched profile can read (Q759). */
export type IngestCampaignTab = {
  sheet_name: string
  /** Bonus-only tab (sheet rule default bonus): load into the same plan after its paid tab. */
  bonus: boolean
  line_count: number
  total_media_amount: number
}

export type IngestReviewPackage = {
  detected_publisher: string | null
  publisher_confidence: number
  match_reasons: string[]
  profile: PublisherProfileConfig | null
  /** Primary line-item sheet under review. */
  sheet_name: string | null
  column_mapping: ColumnMappingRow[]
  proposal: IngestProposal | null
  ignored: IgnoredSummary
  /**
   * AVA mapping proposals (required field unmatched + leftover headers only).
   * Never auto-applied — human Accept/Override writes via remap.
   */
  ava_mapping_proposals: AvaColumnMappingProposal[]
  /** Anthropic invocations for this review (0 when required coverage is complete). */
  ava_call_count: number
  /** Leftover headers + sample cells for POST /api/admin/ingest/ava-mapping. */
  unmapped_column_samples: UnmappedColumnSample[]
  /** Template-first field coverage (Section A / completeness). */
  template_coverage: TemplateCoverage | null
  detected_media_type: string | null
  media_type_status: MediaTypeStatus
  /**
   * True when detect confidence is below UNKNOWN_PUBLISHER_CONFIDENCE (or no
   * profile). UI must ask which catalogue publisher — never guess.
   */
  needs_catalogue_choice: boolean
  /** Tabs the matched profile can read; more than one paid tab = ask (Q759). */
  campaign_tabs?: IngestCampaignTab[]
  /** True until a person picks which tab goes to this plan. Accept is blocked. */
  needs_tab_choice?: boolean
  /** The tab a person picked; reparses keep it. */
  picked_sheet_name?: string | null
  source_file_name: string | null
  /**
   * Chat-side session for confirm-then-ask (MBA pick + answered cards).
   * Lives on the staged package so it survives overlay persist without a migration.
   */
  ava_chat?: {
    selectedMbaNumber?: string | null
    answers?: Record<string, string>
    emittedQuestionIds?: string[]
  }
  /**
   * Independent line audit (IG-11). Nested jsonb on the staged package —
   * never a chat-turn model call. Absent when skipped (unknown publisher,
   * INGEST_AUDIT=off, or tests without a client).
   */
  line_audit?: LineAudit
  /**
   * Per-row Parse Review decisions (IG-11). Nested jsonb on the staged
   * package — reload and hand-over share the same overlay. No new column.
   */
  parse_review?: ParseReviewState
  /**
   * Model-proposed profile for an unmatched file. `confirmed: false` until
   * the planner accepts field-by-field — never used as `profile` for load.
   */
  proposed_profile?: ProposedPublisherProfile
  /** All sheet shapes for debugging / multi-sheet accept later. */
  sheets: Array<{
    sheet_name: string
    line_item_sheet_confidence: number
    is_line_items: boolean
    proposal: IngestProposal | null
  }>
}

function mediaTypeStatusFor(profile: PublisherProfileConfig | null): {
  detected_media_type: string | null
  media_type_status: MediaTypeStatus
} {
  const raw = profile?.media_type?.trim().toLowerCase() ?? ""
  if (!profile || !raw) {
    return { detected_media_type: null, media_type_status: "unknown" }
  }
  if (raw === "ooh" || raw === "radio") {
    return { detected_media_type: raw, media_type_status: "detected" }
  }
  return { detected_media_type: raw, media_type_status: "ambiguous" }
}

function buildColumnMapping(
  shape: DetectedSheetShape,
  profile: PublisherProfileConfig,
): ColumnMappingRow[] {
  const byHeader = new Map(
    Object.entries(profile.column_map).map(([k, v]) => [
      k.replace(/\s+/g, " ").trim().toLowerCase(),
      v,
    ]),
  )
  return shape.descriptor_columns.map((d) => {
    const key = d.header.replace(/\s+/g, " ").trim().toLowerCase()
    const mapped_to = byHeader.get(key) ?? null
    return {
      header: d.header,
      mapped_to,
      unmapped: mapped_to == null,
      sheetName: shape.sheet_name,
    }
  })
}

/** First letter-bearing cell on an unparsed leftover row — extracted, never invented. */
export function labelUnparsedRows(shape: DetectedSheetShape): {
  rowCount: number
  labels: string[]
} {
  const grouped = new Set(shape.grouping_rows)
  const data = new Set(shape.data_rows)
  const descCols = shape.descriptor_columns.map((d) => d.col)
  const order: string[] = []
  const counts = new Map<string, { label: string; count: number }>()
  let rowCount = 0
  for (let r = shape.header_row + 1; r < shape.matrix.length; r++) {
    if (grouped.has(r) || data.has(r)) continue
    const row = shape.matrix[r]
    if (!row) continue
    let any = false
    for (let c = 1; c < row.length; c++) {
      if (row[c]) {
        any = true
        break
      }
    }
    if (!any) continue
    rowCount++
    const label = firstLetterCell(row, descCols)
    if (!label) continue
    const trimmed = label.replace(/\s+/g, " ").trim()
    const key = trimmed.toUpperCase()
    const prev = counts.get(key)
    if (prev) {
      prev.count++
      continue
    }
    counts.set(key, { label: trimmed, count: 1 })
    order.push(key)
  }
  const labels = order.map((key) => {
    const entry = counts.get(key)!
    return entry.count > 1 ? `${entry.label} ×${entry.count}` : entry.label
  })
  return { rowCount, labels }
}

function firstLetterCell(row: string[], preferredCols: number[]): string | null {
  const order = [
    ...preferredCols,
    ...row.map((_, c) => c).filter((c) => c > 0 && !preferredCols.includes(c)),
  ]
  for (const c of order) {
    const value = row[c]
    if (typeof value !== "string" && typeof value !== "number") continue
    const raw = String(value).replace(/\s+/g, " ").trim()
    if (raw && /[A-Za-z]/.test(raw) && raw !== "[object Object]") return raw
  }
  return null
}

export function buildIgnoredSummary(args: {
  allShapes: DetectedSheetShape[]
  profile: PublisherProfileConfig | null
  primary: DetectedSheetShape | null
  column_mapping: ColumnMappingRow[]
  /** Unique unmapped headers (already deduped). Overrides column_mapping when set. */
  columns_unmapped?: string[]
}): IgnoredSummary {
  const { allShapes, profile, primary, column_mapping } = args
  const sheets_skipped: string[] = []
  for (const s of allShapes) {
    if (!profile) {
      if (s.line_item_sheet_confidence < 0.5) {
        sheets_skipped.push(s.sheet_name)
      }
      continue
    }
    if (!sheetIsLineItems(profile, s.sheet_name)) {
      sheets_skipped.push(s.sheet_name)
    } else if (s.line_item_sheet_confidence < 0.4) {
      sheets_skipped.push(s.sheet_name)
    }
  }

  const columns_unmapped =
    args.columns_unmapped ??
    dedupeUnmappedColumnSamples(
      column_mapping
        .filter((c) => c.unmapped)
        .map((c) => ({ header: c.header, sample_values: [] })),
    ).map((c) => c.header)

  const labelled = primary
    ? labelUnparsedRows(primary)
    : { rowCount: 0, labels: [] as string[] }
  const rows_unparsed = labelled.rowCount
  const rows_unparsed_labels = labelled.labels

  const spoken: string[] = []
  if (sheets_skipped.length > 0) {
    spoken.push(
      `${sheets_skipped.length} sheet${sheets_skipped.length === 1 ? "" : "s"} skipped: ${sheets_skipped.join(", ")}`,
    )
  }
  if (rows_unparsed > 0) {
    const named =
      rows_unparsed_labels.length > 0
        ? `: ${rows_unparsed_labels.join(" / ")}`
        : ""
    spoken.push(
      `${rows_unparsed} row${rows_unparsed === 1 ? "" : "s"} unparsed${named}`,
    )
  }
  if (columns_unmapped.length > 0) {
    spoken.push(
      `${columns_unmapped.length} column${columns_unmapped.length === 1 ? "" : "s"} unmapped`,
    )
  }

  return {
    sheets_skipped,
    rows_unparsed,
    rows_unparsed_labels,
    columns_unmapped,
    spoken,
  }
}

/**
 * Sheets the profile reads as a campaign: not an ignore rule, profile match
 * over the unknown threshold, at least one buy row.
 */
export function listCampaignTabs(
  shapes: DetectedSheetShape[],
  profile: PublisherProfileConfig,
): IngestCampaignTab[] {
  const out: IngestCampaignTab[] = []
  for (const s of shapes) {
    const rule = sheetRuleFor(profile, s.sheet_name)
    if (rule?.role === "ignore") continue
    if (s.data_rows.length === 0) continue
    const m = pickBestProfile([profile], s)
    if (!m || m.confidence < UNKNOWN_PUBLISHER_CONFIDENCE) continue
    const p = proposeLineItemsFromSheet(s, profile)
    if (p.line_items.length === 0) continue
    out.push({
      sheet_name: s.sheet_name,
      bonus: rule?.default_booking_status === "bonus",
      line_count: p.line_items.length,
      total_media_amount: p.reconciliation.total_media_amount,
    })
  }
  return out
}

export async function buildIngestReviewWithPrimary(
  buffer: Buffer,
  profiles: PublisherProfileConfig[],
  options: BuildIngestReviewOptions = {},
): Promise<{
  review: IngestReviewPackage
  primary: DetectedSheetShape | null
}> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer)
  const allShapes = wb.worksheets.flatMap((ws) => detectSheetShapes(ws))

  // Pick the best (profile, sheet) pair.
  let best: {
    shape: DetectedSheetShape
    match: ReturnType<typeof pickBestProfile>
  } | null = null

  for (const shape of allShapes) {
    const match = pickBestProfile(profiles, shape)
    if (!match) continue
    if (!best || match.confidence > (best.match?.confidence ?? 0)) {
      best = { shape, match }
    }
  }

  // Prefer a sheet that is line_items under the matched profile.
  if (best?.match) {
    const profile = best.match.profile
    const lineSheets = allShapes.filter((s) =>
      sheetIsLineItems(profile, s.sheet_name),
    )
    let top: DetectedSheetShape | null = null
    let topScore = -1
    for (const s of lineSheets) {
      const m = pickBestProfile([profile], s)
      const score =
        (m?.confidence ?? 0) * 0.7 + s.line_item_sheet_confidence * 0.3
      if (score > topScore) {
        topScore = score
        top = s
      }
    }
    if (top) best = { shape: top, match: best.match }
  }

  const pinnedName = options.pinnedPublisherName?.trim()
  if (pinnedName) {
    const pinned = profiles.find(
      (p) =>
        p.publisher_name.replace(/\s+/g, " ").trim().toLowerCase() ===
        pinnedName.replace(/\s+/g, " ").trim().toLowerCase(),
    )
    if (pinned) {
      let top: DetectedSheetShape | null = best?.shape ?? null
      let topScore = -1
      for (const s of allShapes) {
        const m = pickBestProfile([pinned], s)
        const score =
          (m?.confidence ?? 0) * 0.7 + s.line_item_sheet_confidence * 0.3
        if (score > topScore) {
          topScore = score
          top = s
        }
      }
      best = {
        shape: top ?? allShapes[0]!,
        match: {
          profile: pinned,
          confidence: 1,
          reasons: ["human catalogue pick"],
        },
      }
    }
  }

  const unknown =
    !pinnedName && isUnknownPublisherMatch(best?.match ?? null)

  const tabProfile = unknown ? null : (best?.match?.profile ?? null)
  const campaign_tabs = tabProfile ? listCampaignTabs(allShapes, tabProfile) : []
  const pinnedSheet = options.pinnedSheetName?.trim()
  const pickedShape = pinnedSheet
    ? allShapes.find(
        (s) =>
          s.sheet_name.trim() === pinnedSheet &&
          campaign_tabs.some((t) => t.sheet_name.trim() === pinnedSheet),
      )
    : undefined
  if (best && pickedShape) best = { ...best, shape: pickedShape }
  const paidTabs = campaign_tabs.filter((t) => !t.bonus)
  const needs_tab_choice = !pickedShape && paidTabs.length > 1

  const profileMatch = unknown ? null : (best?.match?.profile ?? null)
  const primary = unknown ? null : (best?.shape ?? null)
  const proposedDraft = unknown
    ? proposePublisherProfileFromShapes(allShapes)
    : null
  const displayShape = unknown
    ? allShapes.reduce<DetectedSheetShape | null>((top, s) => {
        if (
          !top ||
          s.line_item_sheet_confidence > top.line_item_sheet_confidence
        ) {
          return s
        }
        return top
      }, null)
    : primary
  const profile =
    profileMatch && primary
      ? overlayMoneySynonyms(profileMatch, primary)
      : profileMatch
  let publisher_confidence = best?.match?.confidence ?? 0
  const column_mapping =
    primary && profile
      ? buildColumnMapping(primary, profile)
      : displayShape && proposedDraft
        ? buildColumnMapping(displayShape, proposedDraft)
        : []

  let proposal =
    primary && profile ? proposeLineItemsFromSheet(primary, profile) : null
  if (proposal && profile) {
    proposal = applyFieldDefaultsToProposal(proposal, profile)
  }
  if (proposal && needs_tab_choice) {
    proposal = {
      ...proposal,
      reconciliation: {
        ...proposal.reconciliation,
        accept_ok: false,
        block_reason: `This file has ${paidTabs.length} campaign tabs (${paidTabs.map((t) => t.sheet_name).join(", ")}). Pick which tab goes to this plan.`,
      },
    }
  }

  const media = mediaTypeStatusFor(unknown ? null : profile)
  let template_coverage: TemplateCoverage | null = null
  if (!unknown && profile && media.detected_media_type) {
    try {
      template_coverage = evaluateTemplateCoverage({
        mediaType: media.detected_media_type,
        profile,
        shape: primary,
        proposal,
      })
      const attached = await attachControlledResolutions({
        coverage: template_coverage,
        mediaType: media.detected_media_type,
        profile,
        proposal,
      })
      template_coverage = attached.coverage
      proposal = attached.proposal
      publisher_confidence = Math.max(
        publisher_confidence,
        template_coverage.completeness,
      )
    } catch {
      template_coverage = null
    }
  }

  const lineShapes =
    profile != null
      ? allShapes.filter((s) => sheetIsLineItems(profile, s.sheet_name))
      : []
  const sampleShapes =
    lineShapes.length > 0 ? lineShapes : primary ? [primary] : []

  const leftoverHeaders =
    template_coverage?.not_used.map((n) => n.header) ?? []
  const rawSamples: UnmappedColumnSample[] = []
  if (profile && leftoverHeaders.length > 0) {
    for (const shape of sampleShapes) {
      rawSamples.push(
        ...buildUnmappedColumnSamples(shape, leftoverHeaders),
      )
    }
  } else if (profile && !template_coverage) {
    for (const shape of sampleShapes) {
      const um = unmappedHeaders(
        profile,
        shape.descriptor_columns.map((d) => d.header),
      )
      rawSamples.push(...buildUnmappedColumnSamples(shape, um))
    }
  }
  const unmapped_column_samples = dedupeUnmappedColumnSamples(rawSamples)

  const ignored = buildIgnoredSummary({
    allShapes,
    profile,
    primary: primary ?? displayShape,
    column_mapping,
    columns_unmapped:
      leftoverHeaders.length > 0
        ? leftoverHeaders
        : unmapped_column_samples.map((c) => c.header),
  })

  const sheets = allShapes.map((s) => {
    const is_line_items = profile
      ? sheetIsLineItems(profile, s.sheet_name)
      : s.line_item_sheet_confidence >= 0.5
    return {
      sheet_name: s.sheet_name,
      line_item_sheet_confidence: s.line_item_sheet_confidence,
      is_line_items,
      proposal:
        is_line_items && profile
          ? proposeLineItemsFromSheet(s, profile)
          : null,
    }
  })

  let ava_mapping_proposals: AvaColumnMappingProposal[] = []
  let ava_call_count = 0
  if (!options.skipAva) {
    const unmatchedRequired =
      template_coverage?.required.filter((f) => !f.matched) ?? []
    const ava = await runAvaColumnMappingProposals({
      publisherName: profile?.publisher_name ?? null,
      publisherConfidence: publisher_confidence,
      unmatchedRequired,
      leftoverHeaders:
        leftoverHeaders.length > 0
          ? leftoverHeaders
          : unmapped_column_samples.map((c) => c.header),
      unmappedHeaders: unmapped_column_samples.map((c) => c.header),
      columns: unmapped_column_samples,
      client: options.avaMappingClient ?? null,
    })
    ava_mapping_proposals = ava.proposals
    ava_call_count = ava.ava_call_count
  }

  const review: IngestReviewPackage = {
    detected_publisher: unknown ? null : (profile?.publisher_name ?? null),
    publisher_confidence,
    match_reasons: best?.match?.reasons ?? [],
    profile: unknown ? null : profile,
    sheet_name: primary?.sheet_name ?? null,
    column_mapping,
    proposal: unknown ? null : proposal,
    ignored,
    ava_mapping_proposals,
    ava_call_count,
    unmapped_column_samples,
    template_coverage: unknown ? null : template_coverage,
    detected_media_type: media.detected_media_type,
    media_type_status: unknown ? "unknown" : media.media_type_status,
    needs_catalogue_choice: unknown,
    campaign_tabs,
    needs_tab_choice,
    picked_sheet_name: pickedShape?.sheet_name ?? null,
    source_file_name: options.sourceFileName ?? null,
    sheets,
    ...(proposedDraft
      ? { proposed_profile: { draft: proposedDraft, confirmed: false } }
      : {}),
  }
  return { review, primary }
}

export async function buildIngestReviewFromBuffer(
  buffer: Buffer,
  profiles: PublisherProfileConfig[],
  options: BuildIngestReviewOptions = {},
): Promise<IngestReviewPackage> {
  const { review } = await buildIngestReviewWithPrimary(
    buffer,
    profiles,
    options,
  )
  return review
}

export async function buildIngestReviewFromFile(
  filePath: string,
  profiles: PublisherProfileConfig[],
  options: BuildIngestReviewOptions = {},
): Promise<IngestReviewPackage> {
  const fs = await import("node:fs/promises")
  const buf = await fs.readFile(filePath)
  return buildIngestReviewFromBuffer(Buffer.from(buf), profiles, options)
}
