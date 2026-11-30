# Discovery: AVA drafts a media plan from a brief (roadmap 3.2, gate R7)

Status: DISCOVERY, waiting for Luke's pick (read only, nothing built).
Date: 30 Nov 2026. Thread: AVA roadmap build.

## The ask

R7 (approved 30 Nov): AVA drafts a plan from a brief, saved as a draft version only. AVA never publishes.

## What already exists

- The create and edit forms share `app/mediaplans/_form/`.
- AVA can already fill the form, and only the form:
  - `apply_form_patch` sets campaign fields.
  - `load_ingest_into_form` and `apply_parsed_plan` load line items into the form.
  - The person then saves. With `plan_drafts` on, Save draft keeps an unpublished version.
  - No AVA path writes a plan version itself.
- Hard rules a plan draft touches:
  - Fee math goes through `burstAmounts.ts`.
  - The `bursts` shape and `line_item_id` are cross-domain contracts.
  - Money is integer cents.
  - Behaviour of the twin pages lives in `_form`.

## Options

| | What happens | Risk | Size |
|---|---|---|---|
| **A (recommended)** | On the create page, AVA reads the brief from the chat or an attached file. It proposes campaign details plus one line per channel, with budget, dates and a buy type. A card shows the outline. Fill form loads it through the existing patch and line-items paths. The form then computes fees, bursts and line ids as it does for a person. The person checks it and presses Save draft. | Low. There is no new write path: the form and the person's own Save do the writing, so every contract keeps its one owner. | M |
| B | The same proposal, but Confirm on the card saves a draft version on the server through `savePlanVersion`. | Medium to high. A second writer of plan versions would build bursts and line ids outside the form, which is the blast radius CLAUDE.md warns about. | L |
| C | AVA writes only an outline table (channels, split, dates, KPIs) in chat for the person to build from. | None. It does not save a draft, so R7 is only half met. | S |

## Recommendation

A, at 80% confidence. These answers would raise it:

1. **First channels.** I recommend Search, Social and Programmatic display first, because their lines are budget plus dates plus buy type. TV, radio and OOH need station or site lists and come later.
2. **Brief format.** I recommend typed or pasted text and .docx or .pdf briefs. For a PDF, the chat reads its text with no tools (C-372). A brief is staff or client text, so the outline turn offers no write tools, and Fill form is the person's press.
3. **Budget split.** I recommend that AVA proposes a split and the card shows it as editable, and that AVA never invents rates. Rates come from the publisher profile when one exists; otherwise the field is left empty for the person.

## Not in scope

- Publishing.
- Editing an existing published plan. Tier B (3.3) covers that, through the same form.
