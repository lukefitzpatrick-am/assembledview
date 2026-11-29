/**
 * MI workbook sheet names and who may see them (C-411 A, Luke, 29 Nov 2026).
 * Clients see every MI sheet. The map is passed to `filterWorkbookBufferForAudience`
 * for MI exports only, so these generic names stay internal in other workbooks.
 * A new MI sheet needs a row here or clients lose it (fails closed).
 */
import type { ExportAudience, SheetAudienceMap } from "@/lib/docs/exportSheetVisibility"

export const MI_COVER_SHEET = "Cover"

export const MI_TAB_ORDER = [
  "Search", "Social", "Programmatic", "Direct Digital", "YouTube", "BVOD",
  "Audio", "OOH", "Print", "Cinema", "Television",
] as const

const CLIENT: readonly ExportAudience[] = ["internal", "client"]

export const MI_SHEET_AUDIENCES: SheetAudienceMap =
  Object.fromEntries([MI_COVER_SHEET, ...MI_TAB_ORDER].map((name) => [name, CLIENT]))
