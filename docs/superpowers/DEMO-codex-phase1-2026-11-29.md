# Demo script: Codex phase 1

Status: ready to use once phase 1 (060811a..34a85e8 on `claude/project-thread-8i5mps`) is in a build you can open. About 15 minutes.

## Can the switches be on for you only?

No. Feature switches are global: one row per switch in `feature_switches`, read by every deployment that uses that database. Nothing in the registry is per user. Two things limit who sees Codex today:

1. **Tasks (Codex) `codex_v2`** must be on for any Codex screen or route to work. No switch row exists for it (checked 29 Nov), so each deployment reads its own `CODEX_V2` env var. That env var is the per-deployment lever: on for your localhost or one preview, off in production.
2. **Only the `admin` role reaches Codex** (`CODEX_SHADOW_ROLES`). Staff with the admin role would see it wherever `codex_v2` is on.

The phase 1 switches (`codex_links`, `codex_triage`, `codex_inbox_v2`, `codex_work_views`) all require `codex_v2`. While production reads `codex_v2` off, turning those four on in the database changes nothing in production. Only the deployment where `CODEX_V2=on` shows them.

### Before you start, check production

1. Open the Admin Features page on production and find **Tasks (Codex)**. It must read **off**.
2. If it reads on, Codex is already visible to every admin. Tell me, and choose one of these:
   - Turn it off there for now. Check what else reads it first (its description on the page).
   - Ask for a small per-person allowlist build (a short list of emails that can see Codex). That needs its own approval.

### Never on localhost or the preview

Do not press **Save current values** on the Features page, and do not save **Tasks (Codex)**. Saving writes a database row, and a `codex_v2` row would switch Codex on in production too. Toggle only the four phase 1 switches and **Tasks: write tasks only in Tasks**.

## Setup

Use localhost or a preview. Localhost needs nothing new.

**Localhost (recommended).** Each command on its own, in PowerShell:

1. `cd C:\Projects\avmediaplan`
2. `git fetch origin claude/project-thread-8i5mps`
3. `git checkout claude/project-thread-8i5mps`
4. Add the line `CODEX_V2=on` to `.env.local`.
5. `npm run dev`

**Preview.** It needs three things:
- `CODEX_V2=on` set for the Preview environment of that branch only;
- the preview URL allowed in Auth0's callback and logout lists;
- Vercel deployment protection left on, so only you can open it.

Then, once on either:

6. Apply migration 0127: run `sql/supabase/2026-11-29_0127_codex_links_SUPABASE.sql` in the Supabase SQL editor. It creates an empty table.
7. On the Admin Features page, turn on, in this order:
   1. **Tasks: links to clients, MBAs and plans**
   2. **Tasks: triage meeting actions**
   3. **Tasks: For you inbox**
   4. **Tasks: client and MBA work view**
   5. **Tasks: write tasks only in Tasks**, if it is not on already. It powers the Ctrl K capture.
8. Reload the page.

## The demo

1. **The flood, sorted (Triage).**
   1. Open Tasks, then the **Triage** tab. Around 577 open meeting actions are grouped by person, with Brad, Luke and Chelsea at the top.
   2. Open a person, then a meeting. The actions are listed oldest first. The **Suggested MBA** buttons are that client's plans that were live on the meeting date.
   3. Set **No activity for** to 30. The button reads **Select N older than 30 days**, with the count before anything is selected.
   4. Press it, then **Close**. A confirm shows **Close N tasks?** Press **Cancel** for the demo, or **Confirm** on one meeting you're happy to clear.
   5. Press one **Suggested MBA** button, check the confirm text and confirm. Those tasks now carry the MBA.
2. **One inbox (For you).**
   1. Open **Inbox**. **For you** sits at the top: AVA suggestions, your unread notifications and the meeting actions assigned to you.
   2. Press `j` and `k` to move. Press `e` on a meeting action: it completes, and the toast offers **Undo**. Press Undo.
   3. On an AVA suggestion, `a` accepts it and `x` dismisses it.
3. **Links.**
   1. Open any task. The **Links** section is under the details.
   2. Add **MBA** with an MBA number in any case, for example `golf025`. It is stored as the plan spells it and opens the plan.
   3. Add a **Web link** to a SharePoint file with the label "Signed IO". It opens in a new tab.
   4. Try a client id that doesn't exist. The app refuses it with "that target was not found".
4. **Work view.** In the Tasks filter, choose one client, or open `/tasks?mba=<an MBA>`. A card above the list shows the client's plans live now or next with open task counts, its latest meetings with their open actions, and the tasks linked to it.
5. **Capture from anywhere.**
   1. Open any MBA plan page (`/mediaplans/mba/<mba>/edit`) and press Ctrl K. **Create** offers **New task for <MBA> · <campaign>**.
   2. Pick it. Tasks opens the new task dialog with the client and MBA filled in. Nothing is saved until you press Save.
   3. Back on Tasks, press `c`. The cursor jumps to quick add.

## After the demo

- To hide it again on localhost, remove `CODEX_V2=on` from `.env.local` and restart. Production is unaffected throughout as long as it reads Tasks (Codex) off.
- The four switch rows can stay. They do nothing while `codex_v2` is off.
- Not in phase 1 yet: live pacing and billing figures on MBA chips (P1-3, waiting on your choice of placement), and a picker for links (you type the id).
