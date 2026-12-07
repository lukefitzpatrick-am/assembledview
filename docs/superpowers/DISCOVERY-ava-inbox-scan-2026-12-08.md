# Discovery: Ava scans mail, Teams and calendar into one task list (roadmap 4.3, Q88 and Q90)

Status: proposed, waiting on Luke's answers to Q103 to Q108. Read-only discovery; nothing is built. Replaces the picked-email design in `DISCOVERY-ava-mail-to-tasks-2026-12-07.md` after Luke's answers on 8 Dec (Q88: scan the inbox, combined with AssembledView, like his "morning board refresh"; Q89: read the body; Q90: include Teams).

## The ask

Luke's own scheduled task, "morning board refresh", sweeps his Sent, Inbox, Drafts, Teams chats, Fireflies summaries and calendar each weekday morning into one prioritised board: today, the rest of this week, next week on. Each card has a client, a type (action or reply), a headline and a note; open cards carry forward and closed ones drop to a "closed since last refresh" list. Ava should do the same inside AssembledView, combined with what the app already knows (tasks, deadlines, data quality, month end, pacing).

## What exists today

- **My day** (switch `ava_home_brief`) on the dashboard already lists the person's tasks due within 7 days, their Data quality items and month end, from the app's own data (`get_my_priorities`). No AI call.
- **Meeting suggestions** are built (Codex): Fireflies action items become tasks or land in the Tasks Inbox as proposals (`ava_task_proposals`, accepted by a press).
- **Microsoft 365 per person** (Codex phase 2): each person connects their own account in Tasks; tokens come only from `getGraphAccessToken(request, scopes)`, which reads the person's own session. Scopes today: `Mail.ReadBasic`, `Files.Read`, and `Mail.ReadWrite` for Ava's Outlook drafts (on Luke's release list).
- **The taint rule**: text from outside the agency (mail, Teams, meeting notes) never reaches a model that can use tools. A chat that reads it loses every write tool.

## Proposed design (recommended)

1. **When it runs: on the person's visit, never in the background.** The first time each day the person opens Tasks or My day, and whenever they press Refresh. The Graph token is the person's own and needs their session, so a background scan would need an app-wide permission to read every mailbox in the company. We should not ask for that.
2. **What it reads** (the person's own account only, read only):
   - Inbox and Sent, the last 3 working days (Sent catches promises such as "I'll send it Friday"), at most 50 messages.
   - Teams 1:1 and group chats, the last 3 working days, at most 50 messages.
   - Calendar, today plus 5 working days (meetings with a client or a deadline).
   - Fireflies stays as built; its suggestions join the same list.
3. **How it reads.** The server fetches through Graph with the person's token, strips links and images, and sends the text to Claude in one separate extraction call with no tools (the same shape as PDF reading). Claude returns only structured items: title, kind (action or reply), due date only when the text states one, a client name, and which message it came from. The server matches the client against the client list. Captured text never reaches the chat or any tool.
4. **What it stores.** Only the suggestion: a title (up to 200 characters), a one-line note, the source kind (mail, Teams, calendar), the message's Graph id and a link back to it, the received date and the client. Never the email or chat text. Unaccepted suggestions are deleted after 14 days. One suggestion per message (dedupe on the Graph id). Stored in `ava_task_proposals` with three new columns (`source_kind`, `source_ref`, `owner_email`): one migration, number from the coordinator.
5. **Who sees it.** Only the owner. Suggestions from a person's mailbox are scoped to their email; admins do not see each other's.
6. **Where it shows.**
   - My day becomes one list in three buckets (today, this week, next week on), mixing AssembledView items with suggestions, each marked with its source.
   - The Tasks Inbox shows mail and Teams suggestions next to meeting suggestions.
   - Accept creates the task through the Inbox's existing press; Dismiss closes it. A "closed since last refresh" line lists suggestions whose task was done or whose thread the person has since answered.
7. **Ava chat** does not read the suggestions in the first build: they come from outside text and would lock the chat.
8. **Switch** `ava_inbox_scan`, off by default; needs `codex_m365`, `ava_task_proposals` and the migration.

## Microsoft permissions (Q90)

On the existing Entra app "AssembledView Codex M365", delegated Microsoft Graph permissions:

- `Chat.Read`: the person's own Teams 1:1 and group chats. New.
- `Calendars.Read`: the person's own calendar. New.
- `Mail.ReadWrite`: already on Luke's release list for Ava's drafts; it also covers reading mail.

Grant admin consent once, so nobody sees a consent prompt. Teams channel posts would need `ChannelMessage.Read.All`, `Team.ReadBasic.All` and `Channel.ReadBasic.All` as well; not recommended for the first build (Q104). The step for Luke is in `/mnt/project-files/ava-research/ENTRA-ava-teams-calendar-permissions.md`.

## Questions for Luke (Q103 to Q108)

103. When should Ava refresh the list? Recommended: the first time each day you open Tasks or My day, plus a Refresh button. (A background scan would need access to every mailbox in the company.)
104. What should it read? Recommended: Inbox and Sent for the last 3 working days, Teams 1:1 and group chats for the last 3 working days, and your calendar for today plus 5 working days. Teams channel posts not for now.
105. Who gets it first? Recommended: you only for two weeks, then everyone with Tasks.
106. What is kept? Recommended: only each suggestion's title, a one-line note and a link back to the email or chat, never the message text; suggestions you don't accept are deleted after 14 days.
107. Where does it show? Recommended: My day on the dashboard as one list in three buckets with your AssembledView tasks, and the Tasks Inbox next to meeting suggestions.
108. Can Ava's chat read the suggestions? Recommended: not in the first build, because they come from outside text and would lock the chat.

## Effort and confidence

- Effort: large. Graph readers for mail, chats and calendar; the extraction step with tests; the migration; Inbox source kinds; My day buckets; the Refresh and once-a-day trigger.
- Confidence in the design: 85%. It is under 90% because extraction quality on real mail is unknown until Luke's own two weeks (Q105), and the Inbox's accept path must take a mail or Teams source without a client note, which needs a read of the Codex Inbox code with the Codex thread before building.
