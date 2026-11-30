# Discovery: AVA builds a draft plan from an instruction and publisher files (roadmap 3.2, R7), with document reading (roadmap 4.x)

Status: APPROVED 30 Nov 2026 (Luke: the approach, then "yes to all recommended" on questions 1 to 4). Building behind switch `ava_plan_drafts`, off.
Thread: AVA roadmap build.

## What Luke asked for (30 Nov)

A person gives a plain-language instruction and uploads publisher plans. His example instruction:

> Create a media plan for Curatif for $10k a month search and $10k a month social inc fees from Jan to July, same targeting and CPMs as last time. Also add in the radio schedule attached.

Points that follow from his answer:

- The input is an instruction typed in chat, not a brief document.
- AVA follows what the instruction says. "Same as last time" is followed only when the person asks for it, never as a default. When asked, AVA reads the client's earlier plan with its existing read tools (`get_media_plan_summary`, `search_line_items`).
- A budget given "including fees" is worked back by the form's own maths (`budget_includes_fees` and `burstAmounts.ts`), never by AVA.
- Uploaded publisher schedules become plan lines. In his example that is radio, so the work is not limited to Search, Social and Programmatic display.
- AVA never changes money on its own. Rates come from the instruction, the earlier plan when asked, or the publisher file. A missing rate stays empty for the person to fill.

## Design (approach A, approved)

1. **Instruction to outline.** A new read-only tool, `draft_plan_outline` (switch `ava_plan_drafts`, off; create page only), turns the instruction into an outline card.
   - Client, campaign dates and a fee-inclusive flag.
   - One line per channel, with budget per month, dates, buy type and any rates the instruction gave or that came from the earlier plan (and the plan they came from).
   - Anything missing is marked "you fill".
   - The card says plainly that nothing is saved.
2. **Publisher files to lines.** An attached schedule goes through one document path that both features share.
   - An .xlsx or .xls file uses the existing Hub ingest engine (`buildIngestReviewFromBuffer`): staged, reviewed in chat, and loaded with `load_ingest_into_form`. This is already built.
   - A PDF, either a text PDF or a scan, goes through a new extraction step.
     - Claude reads the PDF as a document block in a separate call with no tools, so its text never reaches a turn with write tools (C-372).
     - The step writes rows into the same staged ingest shape, so review, mapping cards and load are the Hub's own.
     - A person checks the rows on the existing review screen before anything is loaded.
3. **One press fills the form.** Fill form loads the outline through the existing paths:
   - campaign fields through `apply_form_patch`;
   - lines through the line items load that `load_ingest_into_form` and `apply_parsed_plan` use.
   - The form then computes fees, bursts and line ids. The person reviews and presses Save draft. AVA never saves or publishes.

This keeps one writer for plan versions (the form) and one parser per file type (the Hub engine). The only new code is the outline tool, the PDF extraction step and the card.

## Questions for Luke (recommended answers first)

1. **Who reads PDFs and scanned schedules?** Recommended: Claude itself (document blocks for text PDFs, page images for scans), through the AVA model settings we already use, with no new vendor. Azure Document Intelligence is kept as a fallback only if a 20-file test of real publisher PDFs misses more than 1 in 50 money cells. OCRia-nano-1 is parked: its licence limits commercial use, and it is weak on tables (research of 29 Nov).
2. **Which publisher files come first?** Recommended: Excel (already working), then PDF (text and scanned). Word and image files come later.
3. **What does AVA do when the instruction leaves something out** (no dates, no split, a rate it can't find)? Recommended: one question card for the dates and the split, and an empty "you fill" field for any rate. AVA never guesses a rate.
4. **Where can it be used?** Recommended: the create page only. To change an existing plan, use the edit form and Tier B (3.3) later.

## Not in scope

- Publishing.
- Saving a draft version on the server.
- A default "copy last time" behaviour.
- Rate cards AVA invents.
