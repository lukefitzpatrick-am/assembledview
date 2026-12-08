/**
 * get_my_suggestions (Q108, switch `ava_inbox_scan`): the person's own open
 * mail, Teams and calendar suggestions (title, short note, due date only:
 * message text is never stored) and the lines and bursts starting within 10
 * working days. A capture tool: offered on /tasks only, and reading it locks
 * saving for the rest of the chat. Never another person's rows.
 */
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { addWorkingDays } from "@/lib/ava/inbox/myList"
import { UPCOMING_WORKING_DAYS } from "@/lib/ava/inbox/myListRead"
import { listSuggestions } from "@/lib/ava/inbox/repo"
import { isMyListOpenFor } from "@/lib/ava/inbox/routeGate"
import { readUpcomingStarts } from "@/lib/ava/inbox/upcomingStarts"

import { jsonContent } from "./helpers"
import type AvaTool from "./types"

export const getMySuggestionsTool: AvaTool = {
  definition: {
    name: "get_my_suggestions",
    description:
      "The person's own suggestions from their Outlook mail, Teams chats and calendar (title, short note, due date) that they haven't accepted or dismissed, plus lines and bursts on published plans starting within 10 working days. Read only. Use for \"what's in my list\", \"what came in from email\", \"what starts soon\". Accept and Dismiss stay on Tasks > Inbox.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  async execute(_input, context) {
    if (!context.roles.includes("admin")) return { content: "Your list is for staff only.", isError: true }
    const me = context.userEmail?.trim().toLowerCase()
    if (!me) return { content: "I can't tell who you are, so I can't read your list.", isError: true }
    if (!(await isMyListOpenFor(me))) return { content: "My list isn't open to you yet.", isError: true }
    const today = getMelbourneTodayISO()
    const [rows, starts] = await Promise.all([
      listSuggestions(me),
      readUpcomingStarts(today, addWorkingDays(today, UPCOMING_WORKING_DAYS)),
    ])
    return {
      content: jsonContent({
        suggestions: rows
          .filter((s) => s.status === "proposed")
          .map((s) => ({ from: s.sourceKind, kind: s.kind, title: s.title, note: s.note, due: s.dueDate })),
        upcomingStarts: starts.map((s) => ({ title: s.title, plan: s.note, starts: s.date })),
        where: "Tasks > Inbox, My list: Make a task or Dismiss there.",
      }),
    }
  },
}
