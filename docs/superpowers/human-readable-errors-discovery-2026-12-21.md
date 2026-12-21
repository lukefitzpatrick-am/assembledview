# Human readable error messages: review and plan

Status: Phase 1 live 21 Dec 2026 (main 8b64dfde). Phase 2 built 21 Dec (routes and screens); left = KNOWN-ISSUES C-797, phase 3 = C-798. Luke answered Q858-869: all as recommended, Q864 Admin > Errors.
Date: 21 Dec 2026. Base for any build: Luke's PC head 0d2f9bba.

## What Brad saw, and why

Brad saved the Humanforce client and got:

> **Could not update the client**
> Failed to update client: Failed to update client

The live server log (Vercel, 21 Dec 12:19pm) shows the real cause. Postgres refused the key contact phone `+61 477 011 082` because that column only holds whole numbers. Postgres even said which value it was (`parameter $12`, which is `keyphone`). The app threw all of that away and said "Failed to update client" twice.

The phone column itself is being fixed in its own thread ("Fix Humanforce client save error", SQL 0188). This plan is about every other error like it.

## How errors reach the screen today

Three layers each lose information.

1. **The server route.** 348 places in API routes answer with a 500. 120 of them send a fixed "Failed to ..." line (90 routes). Only 14 routes use the shared database error reader (`lib/db/pgError.ts`), and even that turns every database refusal into one line: "The database could not save this. Nothing was changed. Try again." That line is safe (no SQL or client data reaches the screen), but it never says which field or what to fix.
2. **The page.** 41 places turn a refusal into "Request failed 500" style text without reading the server's reason. 121 "Failed to ..." lines and 35 "Unknown error" lines live in pages and components. Some wrap the server line in their own, which is how Brad got it twice.
3. **The field.** A good pattern already exists: a refusal can carry `fieldErrors`, and the form shows the message under the field and moves the cursor there (B58, `showServerFieldErrors`). Only 3 forms (publishers) use it, and only 5 routes send it.

Other things the log review found:

- When a save fails, the server log keeps the whole row being saved, so names, emails and phone numbers of client contacts sit in Vercel logs.
- AVA features (client details, campaign setup prefill) failed on 15 Dec with a raw Anthropic message ("tool_choice ... not supported for this model"). Staff saw a generic failure.
- Snowflake timeouts and 60 second time-outs show up as plain failures on pages like Home and Month end. People can't tell "try again in a minute" from "something is broken".

## The plan

One message shape everywhere, built from parts that already exist.

**Every error says four things, in this order:**

1. What didn't happen: "Couldn't save Humanforce".
2. Why, in plain words, naming the field by its on-screen label: "Key contact phone can only hold digits."
3. What to do: "Type it as 0477 011 082, without spaces or +61."
4. Whether anything changed, and a short reference: "Nothing was saved. Ref 7F3K."

**Brad's error, rewritten:**

> **Couldn't save Humanforce**
> Key contact phone can only hold digits. Type it without spaces or +61, for example 0412345678. Nothing was saved. Ref 7F3K

The field also turns red with the same message under it, and the cursor goes there.

### What gets built

| Step | What | Where |
|---|---|---|
| 1 | One server helper that turns any error into the four-part message. It reads Postgres refusals by type (wrong kind of value, too long, missing, duplicate, linked record missing, rule broken, busy) and names the field from the column, using a label map per table. It never sends SQL or values. It logs the reference with the real cause, without client data. | extends `lib/db/pgError.ts`, new `lib/http/apiError.ts` |
| 2 | One page helper that reads any refusal and shows it: field messages under fields, everything else in the one dialog or toast, never wrapped twice. | `components/ui/form.tsx`, one `readApiError` |
| 3 | Forms check the obvious things before saving (phone, ABN, email, numbers, dates), using the same rules as the database, so most of these never reach the server. | form schemas (`lib/validations`) |
| 4 | Plain messages for the other common failures: Snowflake slow or down ("Delivery data is slow to load right now. Try again in a minute."), Microsoft 365 permission, AVA not available, session expired, no access. | same helper |
| 5 | A short writing guide for error text in the brain, and a test that fails when new code adds "Failed to ...", "Unknown error" or a bare status code to the screen. | `docs/brain/`, guard test |

### Order of work

- **Phase 1 (saves, where people lose work):** steps 1, 2 and 5, then the busiest save screens: client add and edit, publishers, plan save and publish, billing and finance approvals, Codex tasks, campaign setup. About 25 routes and their forms.
- **Phase 2 (the rest of the saves and every page load):** the remaining ~65 routes and ~120 page messages, plus step 4.
- **Phase 3 (stop it coming back):** step 3 across the remaining forms, guard test made strict.

Each phase is one .mbox pack on 0d2f9bba (or the head at the time), `npm run gate:main` exit 0 before hand-over, with a smoke list of 5 to 10 errors to trigger by hand. No SQL except 0189 for the Errors list (Q864). No switch (it fixes wrong messages, it adds no behaviour).

### Rules this keeps

- No database text, SQL or client values ever reach the screen (INVARIANTS: responses carry `safeErrorMessage`). The new helper keeps that and only adds the field label and a fix.
- Field errors show under the field, other refusals in the one toast store (INVARIANTS 457-458).
- Each route still does its own checks; nothing here touches permissions.

### Confidence

- Cause of Brad's error: 99% (live log shows Postgres code 22P02 on `keyphone`).
- Counts above: 95% (from code search on live main 84170aa; the repo audit packs moved some files but did not change error text).
- Plan covers what staff actually hit: 85%. The Vercel log only keeps 7 days and shows server errors only. Raising it: the reference codes in phase 1 will show which errors people really see.
- Phase 1 size (about 25 routes, one pack): 80%. I'll confirm the exact list before building.

## Questions for Luke (Q858-869)

Each has a recommended answer. "Yes to all recommended" is fine.

- **Q858.** Show a short reference on every error (like "Ref 7F3K") that staff can send you, and that matches the server log? **Rec: yes.**
- **Q859.** Always say whether anything was saved ("Nothing was saved" / "Your other changes were saved")? **Rec: yes.**
- **Q860.** Who sees technical detail? **Rec: nobody on screen. Admins get a "Copy details" button (reference, time, page, error type, never data).**
- **Q861.** Start with saves (phase 1 list above), then loads? **Rec: yes.**
- **Q862.** Check phone, ABN, email and number fields in the form as people type, so bad values never reach the database? **Rec: yes, client and publisher forms in phase 1, the rest in phase 3.**
- **Q863.** Stop writing client contact details (names, emails, phones) into server logs when a save fails, keeping only field names and the reason? **Rec: yes.**
- **Q864.** An Admin page listing errors staff hit in the last 7 days (reference, person, page, message)? **Rec: not now. Revisit after phase 1 shows how often errors happen.**
- **Q865.** A test that blocks new vague messages ("Failed to ...", "Unknown error", bare status codes) from being added? **Rec: yes.**
- **Q866.** When AVA can't do something, say so plainly ("AVA couldn't read this file right now. Try again, or fill it in by hand.") and flag set-up faults (like the 15 Dec model error) to admins only? **Rec: yes.**
- **Q867.** Leave background jobs (overnight syncs, cron emails) out of this project, since staff don't see them and Ops health already reports them? **Rec: yes, leave them out.**
- **Q868.** Approve the four-part message style above (what didn't happen, why with the field name, what to do, whether anything saved + ref)? **Rec: yes.**
- **Q869.** Ship without a feature switch, since this only fixes messages? **Rec: yes, no switch.**
