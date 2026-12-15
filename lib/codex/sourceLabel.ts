import type { TaskSource } from "@/lib/codex/types"

/** Plain words for where a task came from, for the badge on the task list. */
export function taskSourceLabel(source: TaskSource | string, autoCreated?: boolean | null): string {
  if (source === "ava") return autoCreated ? "Added from a meeting" : "From a meeting"
  if (source === "template") return "From a template"
  if (source === "recurring") return "Repeats"
  if (source.startsWith("profile:")) return "From a client profile"
  return source
}

export function taskSourceHint(source: TaskSource | string, autoCreated?: boolean | null): string {
  if (source === "ava") {
    return autoCreated
      ? "AVA added this from a meeting action item without asking. Dismiss it if it is not needed."
      : "Accepted from a meeting action item in the Inbox."
  }
  if (source === "template") return "Made from a task template."
  if (source === "recurring") return "Made by a repeating task rule."
  return ""
}
