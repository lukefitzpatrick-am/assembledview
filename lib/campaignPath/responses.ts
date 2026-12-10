/**
 * Campaign path phase D: the campaign folder's numbered folders and the
 * response files in 04. Media Responses. Pure; the Graph reads are in
 * responses.server.ts.
 */
import type { DriveChild } from "@/lib/m365/links/write"

/** Schedule files the publisher ingest reads (a PDF only with ava_plan_drafts on). */
export const SCHEDULE_EXTENSIONS = ["xlsx", "pdf"] as const
/** Biggest schedule read from the folder (a workbook; PDFs stop at 4 MB in the ingest). */
export const SCHEDULE_MAX_BYTES = 15 * 1024 * 1024

const extOf = (name: string) => name.toLowerCase().split(".").pop() ?? ""

/** The template folder numbered `n` ("04. Media Responses"), by its number, whatever the words after it say. */
export function numberedFolder(children: readonly DriveChild[], n: number): DriveChild | null {
  const want = new RegExp(`^0?${n}\\.(\\s|$)`)
  return children.find((c) => c.isFolder && want.test(c.name.trim())) ?? null
}

export type ResponseFile = {
  id: string
  name: string
  /** The 04 subfolder it sits in (one per partner), or null at the top of 04. */
  partner: string | null
  size: number
  webUrl: string
  modified: string | null
  /** Why it can't be read into the plan, or null when it can. */
  problem: string | null
}

export function scheduleFileProblem(name: string, size: number): string | null {
  if (!(SCHEDULE_EXTENSIONS as readonly string[]).includes(extOf(name))) return "Not a schedule file (.xlsx or .pdf)."
  if (size > SCHEDULE_MAX_BYTES) return "Over 15 MB."
  return null
}

/** Files at the top of 04 and one level down (a subfolder per partner), newest first within each partner. */
export function responseFiles(top: readonly DriveChild[], sub: ReadonlyMap<string, readonly DriveChild[]>): ResponseFile[] {
  const row = (c: DriveChild, partner: string | null): ResponseFile => ({
    id: c.id,
    name: c.name,
    partner,
    size: c.size,
    webUrl: c.webUrl,
    modified: c.modified,
    problem: scheduleFileProblem(c.name, c.size),
  })
  const out = top.filter((c) => !c.isFolder).map((c) => row(c, null))
  for (const f of top.filter((c) => c.isFolder)) for (const c of sub.get(f.id) ?? []) if (!c.isFolder) out.push(row(c, f.name))
  return out.sort((a, b) => (a.partner ?? "").localeCompare(b.partner ?? "") || (b.modified ?? "").localeCompare(a.modified ?? ""))
}
