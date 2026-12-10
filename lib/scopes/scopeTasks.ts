/**
 * Q210 "Make tasks": one Codex task per deliverable line, each opened in
 * /tasks for a person to confirm (C-200: pages outside /tasks never write).
 */

import { buildTasksComposeHref } from "@/lib/codex/composeLink"

const MAX_TASKS = 20

/** Deliverable lines, bullets and numbering stripped, blanks dropped, first 20. */
export function deliverableTaskLines(deliverables: string | null | undefined): string[] {
  return String(deliverables ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .slice(0, MAX_TASKS)
}

export function scopeTaskHref(args: {
  line: string
  clientId: number | null | undefined
  scopeRef: string
  projectName: string
  scopeUrl: string
}): string {
  return buildTasksComposeHref({
    compose: "task",
    title: args.line,
    description: `From scope ${[args.scopeRef, args.projectName].filter(Boolean).join(": ")}\n${args.scopeUrl}`,
    clientId: args.clientId ?? null,
  })
}
