/**
 * Campaign path phase E: the review step. Pure rules; the reads and writes
 * are in review.server.ts.
 *   - publish note (Q318): one line per published version, what changed;
 *   - approval upload (Q305): the file name in 07. MBA & PO;
 *   - booking before approval (Q319): a warning, never a block;
 *   - which files at the top of the campaign folder are older published plans.
 */
import type { VersionChanges } from "@/lib/mediaplan/versionChanges"
import { isApprovedOrBeyond } from "@/lib/docs/isApprovedOrBeyond"

export const PUBLISH_NOTE_MAX = 300

/** Files a client approval arrives as: the signed MBA, a scan or photo, or the email itself. */
export const APPROVAL_EXTENSIONS = ["pdf", "eml", "msg", "png", "jpg", "jpeg"] as const
/** Vercel caps a request body near 4.5 MB, so an upload through the app stops at 4 MB. */
export const APPROVAL_MAX_BYTES = 4 * 1024 * 1024

const extOf = (name: string) => name.toLowerCase().split(".").pop() ?? ""

export function approvalFileProblem(name: string, size: number): string | null {
  if (!(APPROVAL_EXTENSIONS as readonly string[]).includes(extOf(name))) return "Use a PDF, an email (.eml or .msg) or a picture (.png or .jpg)."
  if (size <= 0) return "The file is empty."
  if (size > APPROVAL_MAX_BYTES) return "The file is over 4 MB. Save a smaller PDF, or put it in 07 by hand."
  return null
}

/** CAM-08 naming: "<mba> - Client approval - v<n> - <yyyymmdd>.<ext>", the extension of the uploaded file. */
export function approvalFileName(mba: string, versionNumber: number, approvedOn: string, uploadedName: string): string {
  return `${mba} - Client approval - v${versionNumber} - ${approvedOn.replace(/-/g, "")}.${extOf(uploadedName)}`
}

/** One line, at most PUBLISH_NOTE_MAX characters, no em dashes. */
export function cleanNote(raw: unknown): string {
  const one = String(raw ?? "")
    .replace(/[—–]/g, ",")
    .replace(/\s+/g, " ")
    .trim()
  return one.length > PUBLISH_NOTE_MAX ? `${one.slice(0, PUBLISH_NOTE_MAX - 3).trimEnd()}...` : one
}

/**
 * The note without AVA: the plan fields that changed, then lines added,
 * removed and changed. `changes` null = the first version sent.
 */
export function plainPublishNote(changes: VersionChanges | null): string {
  if (!changes) return "First version sent to the client."
  if (changes.same) return "Sent again with no changes to the plan."
  const parts: string[] = changes.plan.map((c) => `${c.label} ${c.before} to ${c.after}`)
  const added = changes.lines.filter((l) => l.kind === "added")
  const removed = changes.lines.filter((l) => l.kind === "removed")
  const changed = changes.lines.filter((l) => l.kind === "changed")
  if (added.length) parts.push(`added ${added.map((l) => l.summary).join(", ")}`)
  if (removed.length) parts.push(`removed ${removed.map((l) => l.summary).join(", ")}`)
  if (changed.length) parts.push(`${changed.length} line${changed.length === 1 ? "" : "s"} changed`)
  const text = parts.join("; ")
  return cleanNote(text.charAt(0).toUpperCase() + text.slice(1))
}

/** The changes as plain text for AVA (data, not instructions). */
export function changesForAva(changes: VersionChanges): string {
  const out: string[] = []
  for (const c of changes.plan) out.push(`Plan: ${c.label}: ${c.before} -> ${c.after}`)
  for (const l of changes.lines) {
    if (l.kind === "changed") out.push(`Line changed (${l.channel}): ${l.summary}: ${l.fields.map((f) => `${f.label} ${f.before} -> ${f.after}`).join("; ")}`)
    else out.push(`Line ${l.kind} (${l.channel}): ${l.summary}`)
  }
  return out.join("\n")
}

/**
 * Q319: booking before the client has approved. A warning, never a block.
 * Null when the campaign is Approved, Booked or finished, or nothing is booked yet.
 */
export function bookingBeforeApproval(input: {
  status: string | null
  startDate?: string | null
  endDate?: string | null
  filesIn08: number
}): string | null {
  if (isApprovedOrBeyond(input.status, { startDate: input.startDate, endDate: input.endDate })) return null
  if (input.filesIn08 <= 0) return null
  return `${input.filesIn08} file${input.filesIn08 === 1 ? " is" : "s are"} in 08. Confirms & IOs but the campaign isn't Approved yet. Check the client approval is in before booking.`
}

/**
 * The filed workbooks, each with its version: the published media plan, the
 * AA media plan ("... - Media Plan (AA) - v<n>.xlsx") and the naming
 * conventions workbook ("naming-<mba>-v<n>-<yyyymmdd>.xlsx"). Drafts never match.
 */
const FILED_NAMES = [
  /^(?!DRAFT - ).+ - Media Plan - v(\d+)( partial)?( \(\d+\))?\.xlsx$/i,
  /^(?!DRAFT - ).+ - Media Plan \(AA\) - v(\d+)( partial)?( \(\d+\))?\.xlsx$/i,
  /^naming-[a-z0-9_-]+-v(\d+)-\d{8}( \(\d+\))?\.xlsx$/i,
]
const versionOf = (name: string, kind: RegExp) => Number(kind.exec(name)?.[1] ?? NaN)

/**
 * Luke 15 and 16 Dec: the newest published plan (and AA plan) sits at the top
 * of the campaign folder, the newest naming workbook in 12. Creative; older
 * ones move out. These are the files of the same kind as `keep` (the file
 * just saved) with a lower version, so two publishes close together never
 * archive the newer one.
 */
export function olderPlansAtTop<T extends { name: string; isFolder: boolean }>(children: T[], keep: string): T[] {
  const kind = FILED_NAMES.find((k) => k.test(keep))
  const kept = kind ? versionOf(keep, kind) : NaN
  if (!kind || !Number.isFinite(kept)) return []
  return children.filter((c) => !c.isFolder && versionOf(c.name, kind) < kept)
}
