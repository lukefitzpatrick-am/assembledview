/**
 * Rename sheets (phase 4, Q471-479): files a planner imports into the platform
 * so a matched name carries its plan line id, and pacing links it with no
 * relabel. Download only: nothing is sent to a platform.
 *
 * Which names: the last 30 days of delivery linked to a published plan line by
 * an active LINE_ITEM_LABEL_MAP row (a relabel or a hand map row), whose name
 * on the platform does not end with that line id.
 *
 * The new name keeps the team's name and makes the line id its last part (the
 * part pacing reads). The naming tabs can't give the full name here: their
 * free parts (Meta geo, Google keyword theme, CM360 size) are typed on the
 * trafficking page and never saved.
 *
 * Formats copy Luke's own files (15 Dec): Google Ads web Bulk uploads ("Edit
 * Ad Group(s) Name"), Meta Ads Manager import (AdsManagerTemplate v2.3 columns),
 * CM360 campaign spreadsheet (placement columns), DV360 partial SDF (line items).
 * Pure and client-safe.
 */
import { lineIdTokensInName, parseLineId } from "@/lib/mediaplan/lineIdInName"
import { csvFormulaSafe } from "@/lib/utils/csvFormulaSafe"
import { utcDateISO } from "@/lib/dates/civil"

const RENAME_SOURCES = ["google_ads", "meta", "cm360", "dv360"] as const
export type RenameSource = (typeof RENAME_SOURCES)[number]

export function isRenameSource(value: unknown): value is RenameSource {
  return (RENAME_SOURCES as readonly unknown[]).includes(value)
}

/** One platform item to rename. CM360 and DV360 are found by name, so one name can be several items. */
type RenameTarget = {
  id: string
  /** The name on the platform today (Fivetran's copy). */
  name: string
  newName: string
  campaignId: string | null
  campaignName: string | null
  siteId: string | null
  siteName: string | null
  /** The account an import runs in: Google customer, Meta ad account, CM360 campaign, DV360 advertiser. One file each. */
  group: string | null
  groupName: string | null
}

export type RenameItem = {
  /** The pacing key (PLATFORM_LINE_ITEM_ID). */
  platformEntityId: string
  /** The name as pacing has it (lower case for Google and Meta). */
  name: string
  lineItemId: string
  /** Google customer id, digits only. */
  account: string | null
  lastDate: string
  spend: number
  targets: RenameTarget[]
  /** Rename by hand: no Fivetran item, or a new name the sheet can't write safely. */
  byHand: boolean
}

/**
 * Why a new name can't go in the sheet, or null. Another line id left in the
 * name makes DV360 (which reads an id anywhere) ambiguous, so its delivery
 * would go unmatched; a name starting = + - @ is a formula to Excel.
 */
export function unsafeNewName(newName: string, lineId: string): string | null {
  if (lineIdTokensInName(newName).some((t) => t !== lineId.trim().toLowerCase())) return "it holds another line id"
  if (/^[=+\-@]/.test(newName)) return "it starts with = + - or @"
  return null
}

/**
 * The name with `lineId` as its last hyphen part, or null when it already is.
 * A last part shaped like another line id is replaced; anything else stays and
 * the id is added after it.
 */
export function nameWithLineId(name: string, lineId: string): string | null {
  const id = lineId.trim().toLowerCase()
  const trimmed = name.trim()
  const cut = trimmed.lastIndexOf("-")
  const last = (cut >= 0 ? trimmed.slice(cut + 1) : trimmed).trim().toLowerCase()
  if (last === id) return null
  if (cut >= 0 && parseLineId(last)) return `${trimmed.slice(0, cut + 1)}${id}`
  return trimmed ? `${trimmed}-${id}` : id
}

/** Google's bulk upload writes customer ids as 123-456-7890. */
export function googleCustomerId(raw: string | null): string {
  const digits = String(raw ?? "").replace(/\D/g, "")
  return digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}` : digits
}

export type RenameSheet = {
  filename: string
  kind: "xlsx" | "csv"
  sheetName: string
  headers: string[]
  rows: string[][]
}

const ymd = (d: Date) => utcDateISO(d).replace(/-/g, "")

/** The file for one source; `group` narrows it to one account, as each import runs in one. */
export function renameSheet(source: RenameSource, items: readonly RenameItem[], group: string | null = null, now = new Date()): RenameSheet {
  const all = items.flatMap((i) => i.targets.map((t) => ({ item: i, t })))
  const pairs = group ? all.filter((p) => p.t.group === group) : all
  const tag = group ? `${group.replace(/[^0-9A-Za-z]+/g, "")}-` : ""
  switch (source) {
    case "google_ads":
      return {
        filename: `rename-google-ads-ad-groups-${tag}${ymd(now)}.xlsx`,
        kind: "xlsx",
        sheetName: "Edit Ad Group(s) Name",
        headers: ["Action", "Customer ID", "Campaign ID", "Ad group ID", "Ad group"],
        rows: pairs.map(({ item, t }) => ["Edit", googleCustomerId(item.account), t.campaignId ?? "", t.id, t.newName]),
      }
    case "meta":
      return {
        filename: `rename-meta-ad-sets-${tag}${ymd(now)}.xlsx`,
        kind: "xlsx",
        sheetName: "Ads Manager Template",
        headers: ["Campaign ID", "Campaign Name", "Ad Set ID", "Ad Set Name"],
        rows: pairs.map(({ t }) => [t.campaignId ?? "", t.campaignName ?? "", t.id, t.newName]),
      }
    case "cm360":
      return {
        filename: `rename-cm360-placements-${tag}${ymd(now)}.xlsx`,
        kind: "xlsx",
        sheetName: "Campaign spreadsheet",
        headers: ["Site ID\n(Placement)", "Site name\n(Placement)", "Placement ID\n(Placement)", "Placement name\n(Placement)"],
        rows: pairs.map(({ t }) => [t.siteId ?? "", t.siteName ?? "", t.id, t.newName]),
      }
    case "dv360":
      return {
        filename: `rename-dv360-line-items-sdf-${tag}${ymd(now)}.csv`,
        kind: "csv",
        sheetName: "Line items",
        headers: ["Line Item Id", "Name"],
        rows: pairs.map(({ t }) => [t.id, t.newName]),
      }
  }
}

// The guard never changes a name: unsafeNewName keeps formula-shaped names out of the sheet.
function csvCell(value: string): string {
  const safe = csvFormulaSafe(value)
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function renameSheetCsv(sheet: RenameSheet): string {
  return [sheet.headers, ...sheet.rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n"
}

/** One line under each download button (Q479). */
export const RENAME_HOW_TO: Record<RenameSource, string> = {
  google_ads: "Google Ads: in that account, Tools, Bulk actions, Uploads, then upload the file and preview before applying.",
  meta: "Meta Ads Manager: in that ad account, Import ads in bulk, choose the file, review the changes, then publish.",
  cm360: "CM360: open that campaign, Import, Import spreadsheet, choose the file and review before saving.",
  dv360: "DV360: in that advertiser, Resources, Structured data files, Upload, choose the file and review before applying.",
}
