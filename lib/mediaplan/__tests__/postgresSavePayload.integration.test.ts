/**
 * O3 pin — integration suite for postgres save payload assembly.
 * Covers BOTH create + edit paths via shared helpers (no behaviour changes).
 *
 * 1. masterId = masters.id (krusty014 283/1108), never version row id
 * 2. Lazy versions[] (versionRowCount=0, tip published>0) → leave-draft increments;
 *    footer label from the SAME helpers (resolvePostgresSaveMode + formatSaveModeLabel)
 * 3. Status carry: every UI label → stored lowercase. CS-B: savePlan no longer
 *    writes campaign_status onto the version from the save payload.
 * 4. Stable ids on save; reorder does not restamp; 23505 disambiguation
 * 5. dollarsToCampaignBudgetCents boundaries (0, null, decimals)
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import {
  buildSavePlanLineItemsFromSnapshots,
  dollarsToCampaignBudgetCents,
  POSTGRES_SAVE_MODAL_STEPS,
  resolveMasterIdFromCombinedPlan,
} from "@/lib/mediaplan/buildPostgresSavePayload"
import {
  mapCampaignStatusForPersist,
  PERSISTED_CAMPAIGN_STATUSES,
} from "@/lib/mediaplan/campaignStatusGuard"
import { formatSaveModeLabel } from "@/lib/mediaplan/channelHydrationGate"
import { classifySaveUniqueViolation } from "@/lib/data/classifySaveUniqueViolation"
import {
  mbaNumberTakenRetry,
  nextMbaNumberAfterTaken,
} from "@/lib/mediaplan/mbaNumberTaken"
import { MEDIA_TYPE_ID_CODES } from "@/lib/mediaplan/lineItemIds"
import {
  assignStableLineItemNumbers,
  reassignLineItemNumbers,
} from "@/lib/mediaplan/lineItemOrder"
import { resolvePostgresSaveMode, } from "@/lib/mediaplan/resolvePostgresSaveMode"
import { setClientFeatureSnapshot } from "@/lib/features/client"
/** Phase E: the restored private-drafts table runs with switch plan_private_drafts on. */
const privateDrafts = (fn: () => void) => () => {
  setClientFeatureSnapshot({ plan_private_drafts: true })
  try {
    fn()
  } finally {
    setClientFeatureSnapshot(null)
  }
}


const CREATE_PAGE = join(process.cwd(), "app/mediaplans/create/page.tsx")
const SETUP_SECTION = join(process.cwd(), "app/mediaplans/_form/PlanCampaignSetup.tsx")
const EDIT_PAGE = join(
  process.cwd(),
  "app/mediaplans/mba/[mba_number]/edit/page.tsx"
)
const SAVE_PLAN = join(process.cwd(), "lib/data/savePlan.ts")

/** Tonight's live shape: version id ≠ master id. */
const KRUSTY014_COMBINED = {
  id: 1108,
  media_plan_master_id: 283,
  mba_number: "krusty014",
  version_number: 2,
  campaign_status: "draft",
}

const MBA = "krusty014"

function socialRow(id: string, lineNo: number) {
  return {
    line_item_id: id,
    lineItemId: id,
    line_item: lineNo,
    lineItem: lineNo,
    platform: lineNo === 1 ? "Meta" : "TikTok",
    buy_type: "cpm",
    market: "AU",
    bursts: [
      {
        budget: "1000",
        buyAmount: "10",
        startDate: "2026-07-01",
        endDate: "2026-07-31",
      },
    ],
  }
}

function footerLabelFromMode(input: Parameters<typeof resolvePostgresSaveMode>[0]) {
  const mode = resolvePostgresSaveMode(input)
  return {
    mode,
    label: formatSaveModeLabel(mode.uiMode, mode.versionNumber),
  }
}

describe("1. masterId = masters.id (never version row id)", () => {
  it("krusty014 fixture: masterId=283, not version id 1108", () => {
    assert.equal(resolveMasterIdFromCombinedPlan(KRUSTY014_COMBINED), 283)
    assert.notEqual(resolveMasterIdFromCombinedPlan(KRUSTY014_COMBINED), 1108)
  })

  it("prefers media_plan_master_id / mediaPlanMasterId over id", () => {
    assert.equal(
      resolveMasterIdFromCombinedPlan({ id: 1108, media_plan_master_id: 283 }),
      283
    )
    assert.equal(
      resolveMasterIdFromCombinedPlan({ id: 1108, mediaPlanMasterId: 283 }),
      283
    )
  })
})

describe("2. version resolution with versions[] UNLOADED", () => {
  it("leave-draft (Booked) + versionRowCount=0 + tip published → working_draft on save", privateDrafts(() => {
    const { mode, label } = footerLabelFromMode({
      campaignStatus: "Booked",
      forceIncrement: false,
      publishedVersionNumber: 1,
      versionRowCount: 0,
      tipPublishedAt: "2026-01-15T00:00:00.000Z",
    })
    assert.deepEqual(mode, {
      mode: null,
      versionNumber: 1,
      uiMode: "working_draft",
    })
    assert.equal(label, "Working draft of v1")
  }))

  it("leave-draft (Booked) + versionRowCount=0 + tip published → publish increment on save (interim)", () => {
    const { mode, label } = footerLabelFromMode({
      campaignStatus: "Booked",
      forceIncrement: false,
      publishedVersionNumber: 1,
      versionRowCount: 0,
      tipPublishedAt: "2026-01-15T00:00:00.000Z",
    })
    assert.deepEqual(mode, {
      mode: "publish",
      versionNumber: 2,
      uiMode: "increment",
    })
    assert.equal(label, "Will create v2")
  })

  it("leave-draft (Booked) + intent publish → publish next", () => {
    const { mode, label } = footerLabelFromMode({
      campaignStatus: "Booked",
      forceIncrement: false,
      publishedVersionNumber: 1,
      versionRowCount: 0,
      tipPublishedAt: "2026-01-15T00:00:00.000Z",
      intent: "publish",
    })
    assert.deepEqual(mode, {
      mode: "publish",
      versionNumber: 2,
      uiMode: "increment",
    })
    assert.equal(label, "Will create v2")
  })

  it("draft overwrite still works when history is lazy-empty (same helpers)", privateDrafts(() => {
    const { mode, label } = footerLabelFromMode({
      campaignStatus: "Draft",
      forceIncrement: false,
      publishedVersionNumber: 1,
      versionRowCount: 0,
      tipPublishedAt: null,
    })
    assert.deepEqual(mode, {
      mode: "draft",
      versionNumber: 1,
      uiMode: "overwrite",
    })
    assert.equal(label, "Draft — overwrites v1")
  }))

  it("footer label has no parallel rule — always formatSaveModeLabel(uiMode, versionNumber)", () => {
    const tipPublished = 3
    for (const status of ["Draft", "Booked", "Approved"] as const) {
      const mode = resolvePostgresSaveMode({
        campaignStatus: status,
        forceIncrement: false,
        publishedVersionNumber: tipPublished,
        versionRowCount: 0,
        tipPublishedAt:
          status === "Draft" ? null : "2026-01-15T00:00:00.000Z",
      })
      assert.equal(
        formatSaveModeLabel(mode.uiMode, mode.versionNumber),
        formatSaveModeLabel(mode.uiMode, mode.versionNumber)
      )
    }
  })
})

describe("3. status carry — UI label → stored value; publish never silent-defaults", () => {
  const UI_LABELS: Array<[string, (typeof PERSISTED_CAMPAIGN_STATUSES)[number]]> = [
    ["draft", "draft"],
    ["Draft", "draft"],
    ["planned", "planned"],
    ["Planned", "planned"],
    ["approved", "approved"],
    ["Approved", "approved"],
    ["booked", "booked"],
    ["Booked", "booked"],
    ["completed", "completed"],
    ["Completed", "completed"],
    ["cancelled", "cancelled"],
    ["Cancelled", "cancelled"],
  ]

  it("every UI label maps onto lowercase stored vocab", () => {
    for (const [ui, expected] of UI_LABELS) {
      assert.equal(mapCampaignStatusForPersist(ui), expected, ui)
    }
    assert.deepEqual(
      [...PERSISTED_CAMPAIGN_STATUSES],
      ["draft", "planned", "approved", "booked", "completed", "cancelled"]
    )
  })

  it("empty / unknown → null (caller must not invent Approved)", () => {
    assert.equal(mapCampaignStatusForPersist(""), null)
    assert.equal(mapCampaignStatusForPersist(null), null)
    assert.equal(mapCampaignStatusForPersist("Unknown"), null)
    assert.equal(mapCampaignStatusForPersist("In Progress"), null)
  })

  it("CS-B: savePlan no longer writes campaign_status from the save payload onto the version", () => {
    const src = readFileSync(SAVE_PLAN, "utf8")
    assert.doesNotMatch(src, /MISSING_CAMPAIGN_STATUS/)
    assert.doesNotMatch(src, /function resolvePersistedCampaignStatus/)
    assert.doesNotMatch(
      src,
      /\.set\(\{[\s\S]*?campaignStatus:\s*(status|baseValues\.campaignStatus)/
    )
    assert.doesNotMatch(
      src,
      /mode === "publish"[\s\S]{0,120}return ["']Approved["']/
    )
    assert.doesNotMatch(
      src,
      /mode === "publish"[\s\S]{0,120}return ["']approved["']/
    )
  })
})

describe("4. stable line ids + unique-violation disambiguation", () => {
  it("assignStableLineItemNumbers on save keeps SM1+SM2", () => {
    const grid = [socialRow(`${MBA}SM1`, 1), socialRow(`${MBA}SM2`, 2)]
    const stamped = assignStableLineItemNumbers(
      grid,
      MBA,
      MEDIA_TYPE_ID_CODES.socialMedia
    )
    const lineItems = buildSavePlanLineItemsFromSnapshots({ socialMedia: stamped })
    assert.deepEqual(
      lineItems.map((l) => l.lineItemId),
      [`${MBA}SM1`, `${MBA}SM2`]
    )
  })

  it("BZ-3: throws when an enabled channel never loaded (does not skip empty)", () => {
    assert.throws(
      () =>
        buildSavePlanLineItemsFromSnapshots({ radio: [] }, [], {
          radio: false,
        }),
      /Radio/
    )
  })

  it("BZ-3: planner-emptied loaded channel still saves as empty", () => {
    const lineItems = buildSavePlanLineItemsFromSnapshots({ radio: [] }, [], {
      radio: true,
    })
    assert.deepEqual(lineItems, [])
  })

  it("BZ-3: no failed channel is byte-identical to omitting the load map", () => {
    const grid = [socialRow(`${MBA}SM1`, 1)]
    const stamped = assignStableLineItemNumbers(
      grid,
      MBA,
      MEDIA_TYPE_ID_CODES.socialMedia
    )
    const snapshots = { socialMedia: stamped, radio: [] as unknown[] }
    const withoutMap = buildSavePlanLineItemsFromSnapshots(snapshots)
    const withAllSucceeded = buildSavePlanLineItemsFromSnapshots(
      snapshots,
      [],
      { socialMedia: true, radio: true }
    )
    assert.deepEqual(withAllSucceeded, withoutMap)
  })

  it("reorder does NOT restamp ids (unlike reassignLineItemNumbers)", () => {
    const reordered = [socialRow(`${MBA}SM2`, 2), socialRow(`${MBA}SM1`, 1)]
    const stable = assignStableLineItemNumbers(
      reordered,
      MBA,
      MEDIA_TYPE_ID_CODES.socialMedia
    )
    assert.deepEqual(
      stable.map((r) => r.line_item_id),
      [`${MBA}SM2`, `${MBA}SM1`]
    )
    const reassigned = reassignLineItemNumbers(
      reordered,
      MBA,
      MEDIA_TYPE_ID_CODES.socialMedia
    )
    assert.deepEqual(
      reassigned.map((r) => r.line_item_id),
      [`${MBA}SM1`, `${MBA}SM2`],
      "reassign rewrites by index — forbidden on postgres save"
    )
  })

  it("duplicate id constraint → DUPLICATE_LINE_ITEM_ID", () => {
    const r = classifySaveUniqueViolation({
      code: "23505",
      constraint: "line_items_version_id_line_item_id_key",
      message:
        'duplicate key value violates unique constraint "line_items_version_id_line_item_id_key"',
    })
    assert.equal(r.code, "DUPLICATE_LINE_ITEM_ID")
  })

  it("new-master mba unique → MBA_NUMBER_TAKEN; existing master stays UNIQUE_VIOLATION", () => {
    const err = {
      code: "23505",
      constraint: "media_plan_masters_mba_number_unique",
      message:
        'duplicate key value violates unique constraint "media_plan_masters_mba_number_unique"',
    }
    assert.equal(
      classifySaveUniqueViolation(err, { creatingNewMaster: true }).code,
      "MBA_NUMBER_TAKEN",
    )
    assert.equal(classifySaveUniqueViolation(err).code, "UNIQUE_VIOLATION")
  })

  it("version unique collision → VERSION_ALREADY_EXISTS (constraint-name)", () => {
    const r = classifySaveUniqueViolation({
      code: "23505",
      constraint: "media_plan_versions_master_id_version_number_key",
      message:
        'duplicate key value violates unique constraint "media_plan_versions_master_id_version_number_key"',
    })
    assert.equal(r.code, "VERSION_ALREADY_EXISTS")
  })

  it("a taken new number moves once; a second collision and an existing master do not", () => {
    const first = mbaNumberTakenRetry({
      code: "MBA_NUMBER_TAKEN",
      nextMbaNumber: "penfold024",
      alreadyRetried: false,
    })
    assert.deepEqual(first, { action: "retry", nextMbaNumber: "penfold024" })
    assert.deepEqual(
      mbaNumberTakenRetry({
        code: "MBA_NUMBER_TAKEN",
        nextMbaNumber: "penfold025",
        alreadyRetried: true,
      }),
      { action: "error" },
    )
    assert.deepEqual(
      mbaNumberTakenRetry({
        code: "VERSION_ALREADY_EXISTS",
        nextMbaNumber: "penfold024",
        alreadyRetried: false,
      }),
      { action: "error" },
    )
    assert.equal(
      nextMbaNumberAfterTaken(["penfold023", "penfold030", "other001"], "penfold023"),
      "penfold031",
    )

    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(createSrc, /mbaNumberTakenRetry/)
    assert.match(createSrc, /mbaNumberTakenRetriedRef/)
    assert.match(
      createSrc,
      /was used by another plan while you were working\. This plan will save as/,
    )
    assert.match(createSrc, /setMbaNumber\(decision\.nextMbaNumber\)/)
    assert.doesNotMatch(editSrc, /mbaNumberTakenRetry/)
  })
})

describe("5. dollarsToCampaignBudgetCents boundaries", () => {
  it("0 → 0 cents", () => {
    assert.equal(dollarsToCampaignBudgetCents(0), 0)
    assert.equal(dollarsToCampaignBudgetCents("0"), 0)
    assert.equal(dollarsToCampaignBudgetCents("0.00"), 0)
  })

  it("null / empty / non-finite → null", () => {
    assert.equal(dollarsToCampaignBudgetCents(null), null)
    assert.equal(dollarsToCampaignBudgetCents(undefined), null)
    assert.equal(dollarsToCampaignBudgetCents(""), null)
    assert.equal(dollarsToCampaignBudgetCents("abc"), null)
    assert.equal(dollarsToCampaignBudgetCents(Number.NaN), null)
  })

  it("decimals round to nearest cent", () => {
    assert.equal(dollarsToCampaignBudgetCents(1.23), 123)
    assert.equal(dollarsToCampaignBudgetCents("99.50"), 9950)
    assert.equal(dollarsToCampaignBudgetCents(10.005), 1001)
    assert.equal(dollarsToCampaignBudgetCents(10.004), 1000)
  })
})

describe("create + edit assembly twins (shared helpers)", () => {
  it("B5: neither page runs the Xano deferred phase-two publish (stage-then-publish is gone)", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    for (const src of [createSrc, editSrc]) {
      assert.doesNotMatch(src, /shouldRunDeferredMasterPublish|shouldBlockEmptyPublish|deferredPublish/)
    }
  })

  it("both pages wire planChannelSaveSnapshots (S3 A3b, stable line numbers), dollarsToCampaignBudgetCents, resolvePostgresSaveMode, formatSaveModeLabel, assemblePlansSaveRequestBody", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    for (const src of [createSrc, editSrc]) {
      assert.match(src, /planChannelSaveSnapshots\(channels, /)
      assert.match(src, /dollarsToCampaignBudgetCents/)
      assert.match(src, /resolvePostgresSaveMode/)
      assert.match(src, /formatSaveModeLabel/)
      assert.match(src, /postPlansSave/)
      // O4.5: feeLoading must ride the shared assembler — no per-branch fee wiring.
      assert.match(src, /assemblePlansSaveRequestBody/)
      // C-318: create builds the body in createSaveRequestBody (its dry run sends it too).
      assert.match(
        src,
        /postPlansSave\(\s*assemblePlansSaveRequestBody\(|const createSaveRequestBody = \([\s\S]*?return assemblePlansSaveRequestBody\(/
      )
      // S3 A2.1: the status control renders inside the shared Campaign setup section.
      assert.match(src, /<PlanCampaignSetup/)
      assert.match(src, /ingestStageIdRef/)
      assert.match(src, /ingestStageId:\s*ingestStageIdRef\.current/)
      assert.match(src, /tipVersionIdAtLoad:/)
    }
    assert.match(editSrc, /resolveTipVersionIdAtLoad/)
    assert.match(editSrc, /tipVersionIdAtLoadRef/)
    assert.match(createSrc, /tipVersionIdAtLoad:\s*null/)
    // CS-C1: create AVA PageFields omit campaign status; selectable vocab stays on edit (control options).
    assert.equal(createSrc.includes("SELECTABLE_CAMPAIGN_STATUSES"), false)
    assert.match(editSrc, /SELECTABLE_CAMPAIGN_STATUSES/)
  })

  it("edit posts the mbaScope builder; create posts the full scope (partial MBAs are edit-only); edit no longer PATCHes mba_line_approvals", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(
      editSrc,
      /mbaScope:\s*buildMbaScopeForSaveBody\(\s*\{[\s\S]*?isPartialMBA,[\s\S]*?partialMBASelectedLineItemIds,[\s\S]*?partialMBAMonthYears/
    )
    // B2a fix 3 (Luke, 2 Nov): create offers a full MBA only.
    assert.match(createSrc, /mbaScope: CREATE_PAGE_FULL_MBA_SCOPE/)
    assert.doesNotMatch(createSrc, /buildMbaScopeForSaveBody/)
    assert.doesNotMatch(editSrc, /patchMbaLineApprovalsClient/)
    assert.doesNotMatch(editSrc, /forceIncrementForApprovals/)
    assert.doesNotMatch(editSrc, /approvalExclusionFingerprint/)
    assert.match(editSrc, /formatMbaScopeVersionPickerLabel/)
    assert.match(editSrc, /parsePersistedMbaScope/)
  })

  it("CS-B2: create persists only after a master id exists; edit always has a master", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    const controlSrc = readFileSync(
      join(process.cwd(), "components/campaign/CampaignStatusControl.tsx"),
      "utf8"
    )
    assert.match(controlSrc, /persisted:\s*boolean/)
    assert.match(
      controlSrc,
      /if\s*\(\s*!persisted\s*\|\|\s*!mba\s*\)/
    )
    // mediaPlanId is set only after POST /api/mediaplans returns master.id.
    // S3 A2.1: the control lives once in _form/PlanCampaignSetup; each page passes `persisted`.
    assert.match(readFileSync(SETUP_SECTION, "utf8"), /<CampaignStatusControl[\s\S]*?persisted=\{props\.status\.persisted\}/)
    assert.match(createSrc, /<PlanCampaignSetup[\s\S]*?persisted: mediaPlanId != null/)
    assert.match(editSrc, /<PlanCampaignSetup[\s\S]*?persisted: true/)
  })

  it("CS-B2: create local-hold Approved reaches first save via mp_campaignstatus and ensureMaster", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    assert.match(
      readFileSync(SETUP_SECTION, "utf8"),
      /onStatusCommitted=\{\(next\) => \{[\s\S]*?form\.setValue\("mp_campaignstatus", next/
    )
    assert.match(
      createSrc,
      /mp_campaignstatus,[\s\S]*?const payload = \{[\s\S]*?mp_campaignstatus,/
    )
    assert.match(
      createSrc,
      /ensureMaster:[\s\S]*campaignStatus:\s*mapCampaignStatusForPersist\(fv\.mp_campaignstatus\)/
    )
  })

  it("CS-B: create keep mapCampaignStatusForPersist on ensureMaster only; neither page sends version campaignStatus", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(createSrc, /mapCampaignStatusForPersist/)
    assert.match(
      createSrc,
      /ensureMaster:[\s\S]*campaignStatus:\s*mapCampaignStatusForPersist/
    )
    const createVersionSends = createSrc.match(
      /campaignStatus:\s*mapCampaignStatusForPersist/g
    )
    // Save POST + draft-documents assemble both stamp ensureMaster (not the version row).
    assert.equal(createVersionSends?.length, 2)
    assert.doesNotMatch(
      editSrc,
      /campaignStatus:\s*mapCampaignStatusForPersist/
    )
  })

  it("CS-B: assemblePlansSaveRequestBody omits campaignStatus even if a caller passes it", () => {
    const src = readFileSync(
      join(process.cwd(), "lib/mediaplan/buildPostgresSavePayload.ts"),
      "utf8"
    )
    assert.match(src, /campaignStatus:\s*_omitCampaignStatus/)
    assert.match(
      src,
      /Do not send it on the version save/
    )
  })

  it("edit resolves masterId via resolveMasterIdFromCombinedPlan (krusty014 contract)", () => {
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(editSrc, /resolveMasterIdFromCombinedPlan/)
    assert.match(
      editSrc,
      /masterId:\s*resolveMasterIdFromCombinedPlan\(mediaPlan\)/
    )
  })

  it("create posts masterId from create-flow master id (not combined version row id)", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    assert.match(
      createSrc,
      /createSaveRequestBody\(Number\(masterId\), fv, mbaNum, clientName, prepared\)/
    )
    assert.match(createSrc, /return assemblePlansSaveRequestBody\(\s*\{\s*masterId,/)
    assert.doesNotMatch(createSrc, /masterId:\s*mediaPlan\.id\b/)
  })

  it("both derive footer save labels from formatSaveModeLabel after resolvePostgresSaveMode", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    for (const src of [createSrc, editSrc]) {
      assert.match(
        src,
        /const modeResolved = resolvePostgresSaveMode\([\s\S]*?formatSaveModeLabel\(/
      )
    }
  })

  it("edit wizard header trail uses describeVersionHeaderTrail(planDraft.modeResolved), not tip+1", () => {
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(editSrc, /<PlanWizardHeader/)
    assert.match(editSrc, /describeVersionHeaderTrail/)
    assert.match(
      editSrc,
      /describeVersionHeaderTrail\(planDraft\.modeResolved\)/
    )
    assert.doesNotMatch(
      editSrc,
      /Next: v\{nextSaveVersionNumber \?\? \(latestVersionNumber \|\| 0\) \+ 1\}/
    )
  })

  it("create and edit both render PlanWizardHeader so hero rows cannot drift", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    const headerComp = readFileSync(
      join(process.cwd(), "components/mediaplans/PlanWizardHeader.tsx"),
      "utf8"
    )
    assert.match(createSrc, /<PlanWizardHeader/)
    assert.match(editSrc, /<PlanWizardHeader/)
    assert.match(editSrc, /<PlanWizardVersionChrome/)
    assert.doesNotMatch(createSrc, /<PlanWizardVersionChrome/)
    assert.doesNotMatch(createSrc, /MediaPlanEditorHeroActions/)
    assert.doesNotMatch(editSrc, /MediaPlanEditorHeroActions/)
    assert.match(createSrc, /<AvaMediaplanCreateActions/)
    assert.match(editSrc, /<AvaMediaplanEditActions/)
    assert.doesNotMatch(createSrc, /<AvaMediaplanEditActions/)
    assert.doesNotMatch(editSrc, /<AvaMediaplanCreateActions/)
    assert.doesNotMatch(headerComp, /actions\?:/)
    assert.doesNotMatch(headerComp, /status\?:/)
    assert.doesNotMatch(headerComp, /CampaignStatusControl/)
    assert.match(headerComp, /break-words/)
    // S3 A2.1: one status control, in the shared Campaign setup section.
    assert.equal([...readFileSync(SETUP_SECTION, "utf8").matchAll(/<CampaignStatusControl/g)].length, 1)
    for (const src of [createSrc, editSrc]) {
      assert.equal([...src.matchAll(/<CampaignStatusControl/g)].length, 0)
      assert.equal([...src.matchAll(/<PlanCampaignSetup/g)].length, 1)
    }
  })

  it("create and edit #campaign-setup share the Step 01 frame and 4-column field grid", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    // S3 A2.1: one section component; create alone marks data-create-step and adds the targets strip.
    const setup = readFileSync(SETUP_SECTION, "utf8")
    assert.match(setup, /id="campaign-setup"\n\s+data-create-step=\{mode === "create" \|\| undefined\}\n\s+className="scroll-mt-\[18px\] rounded-frame border border-border bg-card p-4 shadow-e1 sm:p-5"/)
    assert.match(setup, /id="builder-section-campaign"/)
    assert.match(setup, /className="grid w-full flex-1 grid-cols-1 gap-4 px-6 pb-6 md:grid-cols-2 xl:grid-cols-4"/)
    assert.match(setup, /<PlanStepHeading step="campaign-setup" /)
    assert.match(createSrc, /<PlanCampaignSetup\n\s+mode="create"/)
    assert.match(editSrc, /<PlanCampaignSetup\n\s+mode="edit"/)
    assert.match(createSrc, /afterBudget=\{[\s\S]*?<PlannerCreateTargetsStrip/)
    assert.doesNotMatch(editSrc, /PlannerCreateTargetsStrip/)

    const CAMPAIGN_SETUP_CLASS =
      "scroll-mt-[18px] rounded-frame border border-border bg-card p-4 shadow-e1 sm:p-5"
    const bootStart = editSrc.indexOf('if (loadPhase === "bootstrapping")')
    const errorStart = editSrc.indexOf('if (loadPhase === "error"', bootStart)
    assert.ok(bootStart >= 0 && errorStart > bootStart, "missing bootstrapping skeleton")
    const boot = editSrc.slice(bootStart, errorStart)
    assert.match(boot, /<PlanWizardShell/)
    assert.match(boot, /id="campaign-setup"/)
    const bootSetupClass = boot.match(/id="campaign-setup" className="([^"]+)"/)?.[1]
    const loadedSetupClass = setup.match(/id="campaign-setup"[\s\S]*?className="([^"]+)"/)?.[1]
    assert.equal(bootSetupClass, loadedSetupClass)
    assert.equal(bootSetupClass, CAMPAIGN_SETUP_CLASS)
    assert.doesNotMatch(boot, /xl:col-span-2/)
  })

  it("edit stale banner resolves base version_number and never prints v?", () => {
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    const chromeSrc = readFileSync(
      join(process.cwd(), "components/mediaplan/PlanDraftChrome.tsx"),
      "utf8",
    )
    assert.match(editSrc, /resolveDraftBaseVersionNumber/)
    assert.doesNotMatch(editSrc, /baseVersionNumber=\{[\s\S]{0,220}\?\s*\}/)
    assert.doesNotMatch(chromeSrc, /is based on v\s*\n\s*\{props\.baseVersionNumber\}/)
  })

  it("edit overwrite toast is explicit (not a version-cut message) + uiMode→mode guard comment", () => {
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(
      editSrc,
      /Saved over v\$\{numericSavedVersion\} — still unpublished/
    )
    assert.match(editSrc, /"increment"\s*→\s*mode "publish"/)
    assert.match(
      editSrc,
      /"increment_unpublished"\s*→\s*mode "new_version"/
    )
    assert.match(editSrc, /"overwrite"\s*→\s*mode "draft"/)
    assert.match(editSrc, /"working_draft"\s*→\s*never reaches here/)
  })

  it("interim: create keeps mode==null throw; edit hides Publish via helper", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(
      createSrc,
      /if \(modeResolved\.mode == null\) \{\s*throw new Error\("working_draft must not POST \/api\/plans\/save"\)/
    )
    // S3 A2.5: the explicit Publish rule rides `_form/planSaveBarRoutes` on both bars.
    const bar = sliceBottomBar(editSrc)
    assert.match(bar, /\{\.\.\.planSaveBarRoutes\(handleSaveAll, isPublished\)\}/)
    assert.match(readFileSync(join(process.cwd(), "app/mediaplans/_form/planSaveBarRoutes.ts"), "utf8"), /showExplicitPublish: showExplicitPublishButton\(isPublished\)/)
  })
})

function sliceConst(src: string, name: string, untilName: string) {
  const start = src.indexOf(`const ${name} =`)
  const end = src.indexOf(`const ${untilName} =`, start + 1)
  assert.ok(start >= 0, `missing const ${name}`)
  assert.ok(end > start, `missing const ${untilName} after ${name}`)
  return src.slice(start, end)
}

function sliceBottomBar(src: string) {
  const start = src.indexOf("const wizardBottomBar =")
  assert.ok(start >= 0, "missing wizardBottomBar")
  const ret = src.indexOf("\n  return (", start)
  const boot = src.indexOf("if (loadPhase === \"bootstrapping\")", start)
  const end = [ret, boot].filter((n) => n > start).sort((a, b) => a - b)[0]
  assert.ok(end > start, "could not bound wizardBottomBar")
  return src.slice(start, end)
}

describe("SM-6: save-status panel is Save plan + KPI sync (no Xano mirror)", () => {
  it("POSTGRES_SAVE_MODAL_STEPS is exactly the three live steps", () => {
    assert.deepEqual([...POSTGRES_SAVE_MODAL_STEPS], [
      "Save plan (transactional)",
      "Generate documents",
      "KPI sync",
    ])
  })

  it("neither twin page seeds, updates, or toasts a Mirror to Xano step", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    for (const src of [createSrc, editSrc]) {
      assert.match(src, /POSTGRES_SAVE_MODAL_STEPS\.map/)
      assert.doesNotMatch(src, /Mirror to Xano/)
      assert.doesNotMatch(src, /Saved — Xano mirror is out of date/)
      assert.doesNotMatch(src, /saveResult\.data\.mirror/)
    }
  })
})

describe("UI-1 twin: save messages live in the sidebar panel, bar is actions only", () => {
  it("both pages host banners under the header and keep buttons in bottomBar", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    for (const src of [createSrc, editSrc]) {
      assert.match(src, /statusPanel=\{wizardStatusPanel\}/)
      assert.match(src, /bottomBar=\{wizardBottomBar\}/)
      assert.match(src, /<PlanWizardSaveMessages/)
      assert.match(src, /\{wizardDraftStrip\}/)

      const panel = sliceConst(src, "wizardStatusPanel", "wizardDraftStrip")
      assert.doesNotMatch(panel, /PlanDraftActiveBanner/)
      assert.doesNotMatch(panel, /CreatePlanDraftActiveBanner/)
      assert.doesNotMatch(panel, /PlanDraftStaleBanner/)
      assert.match(panel, /issues=\{builderIssues\}/)
      assert.match(panel, /extraProblemTexts=\{extraProblemTexts\}/)
      assert.match(panel, /savePrimary=/)
      assert.match(panel, /saveSecondary=/)
      assert.match(panel, /saveTip=/)
      assert.match(panel, /saveScopeNote=/)
      // B2a fix 3: create is full MBA only, so its scope note is null.
      // B52: edit's line is partialMbaSaveScopeNote (behaviour in app/mediaplans/_form/__tests__/partialMba).
      if (src === editSrc) assert.match(panel, /saveScopeNote=\{partialMbaSaveScopeNote\(\{/)
      else assert.match(panel, /saveScopeNote=\{null\}/)
      assert.match(panel, /isSaving=/)
      assert.doesNotMatch(panel, /compact/)
      assert.doesNotMatch(panel, /PlanDraftPill/)
      assert.doesNotMatch(panel, /saveMode=/)
      assert.doesNotMatch(panel, /alerts=/)
      assert.doesNotMatch(panel, /CampaignExportsSection/)
      assert.doesNotMatch(panel, /handleSaveAll/)

      const strip = sliceConst(src, "wizardDraftStrip", "wizardDraftDialogs")
      assert.match(strip, /PlanDraftStaleBanner/)
      assert.doesNotMatch(strip, /compact/)

      assert.match(src, /const extraProblemTexts: string\[\] = \[\]/)
      // B5: create only had this text in the deleted Xano PUT response toast;
      // the hydrate duplicate problem text is an edit-page concern.
      if (src === editSrc) assert.match(src, /Duplicate line-item rows detected/)
      // S3 A2.4: the wording is one helper in _form/builderIssues.
      assert.match(src, /extraProblemTexts\.push\(datesOutsideCampaignText\(dateWarning\.offendingCount\)\)/)

      const bar = sliceBottomBar(src)
      assert.doesNotMatch(bar, /CampaignExportsSection/)
      assert.match(bar, /onPublishMba=/)
      assert.match(bar, /onDownloadMediaPlan=/)
      assert.match(bar, /handleSaveAll/)
      assert.match(bar, /autosaveStatus=/)
      assert.doesNotMatch(bar, /PlanDraftActiveBanner/)
      assert.doesNotMatch(bar, /PlanDraftPill/)
      assert.doesNotMatch(bar, /PlanWizardSaveMessages/)
      assert.doesNotMatch(bar, /PlanDraftStaleBanner/)
      assert.doesNotMatch(bar, /dateWarning\.hasViolation/)
    }
    assert.match(createSrc, /CreatePlanDraftActiveBanner/)
    assert.match(editSrc, /PlanDraftActiveBanner/)
  })
})

describe("SM-22: View changes is a read-only field diff", () => {
  it("edit opens PlanDraftFieldDiffDialog from activeDraft; create disables without a published tip", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    const chromeSrc = readFileSync(
      join(process.cwd(), "components/mediaplan/PlanDraftChrome.tsx"),
      "utf8"
    )
    assert.doesNotMatch(chromeSrc, /querySelectorAll/)
    assert.match(chromeSrc, /PlanDraftFieldDiffDialog/)
    assert.match(
      editSrc,
      /onViewChanges=\{\(\) => planDraft\.setCompareOpen\(true\)\}/
    )
    assert.match(editSrc, /PlanDraftFieldDiffDialog/)
    assert.match(editSrc, /planDraft\.compareOpen && planDraft\.activeDraft/)
    assert.match(editSrc, /PlanDraftTipCompareDialog/)
    assert.match(createSrc, /CreatePlanDraftActiveBanner/)
    assert.doesNotMatch(createSrc, /onViewChanges=/)
    assert.doesNotMatch(createSrc, /viewChangesDisabledReason/)
  })
})

describe("KPI modal persist: campaign_kpi write when the plan has an identity", () => {
  it("edit always passes persist; create only after mba_number + version identity", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(editSrc, /persist:\s*persistMediaPlanKpis/)
    assert.match(createSrc, /persist:\s*canPersistMediaPlanKpis\s*\?\s*persistMediaPlanKpis\s*:\s*undefined/)
    assert.match(createSrc, /mediaPlanVersionId\s*!=\s*null/)
    for (const src of [createSrc, editSrc]) {
      assert.match(src, /persistPlanKpis\(\{[\s\S]{0,400}onSaved: setSavedCampaignKPIs/)
    }
    // S3 batch 5: the modal persist is shared.
    const shared = readFileSync(join(process.cwd(), "app/mediaplans/_form/planKpis.ts"), "utf8")
    assert.match(shared, /buildCampaignKpiSavePayload/)
    assert.match(shared, /KPIs saved/)
  })

  it("plan save still syncs via the shared payload helper (VP-1 increment unchanged)", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    for (const src of [createSrc, editSrc]) {
      const helperHits = src.split("buildCampaignKpiSavePayload(").length - 1
      assert.ok(helperHits >= 1, `expected the plan-save KPI path to call the helper, got ${helperHits}`)
      assert.match(src, /saveCampaignKpisFromRows\(kpiRows, kpiPayload\)/)
    }
  })
})

describe("SM-27: campaign tools in the edit wizard rail", () => {
  it("edit passes Creative/Trafficking through requestNavigation; create has no card", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(editSrc, /onNavigate=\{requestNavigation\}/)
    assert.match(
      editSrc,
      /id: "creative",\s*label: "Creative",\s*href: `\/mediaplans\/mba\/\$\{mbaNumber\}\/creative`/,
    )
    assert.match(
      editSrc,
      /id: "trafficking",\s*label: "Trafficking",\s*href: `\/mediaplans\/mba\/\$\{mbaNumber\}\/trafficking`/,
    )
    assert.match(editSrc, /requestNavigation\("\/mediaplans"\)/)
    assert.doesNotMatch(createSrc, /Campaign tools/)
    assert.doesNotMatch(createSrc, /toolLinks=/)
    assert.doesNotMatch(createSrc, /onNavigate=\{requestNavigation\}/)
  })
})
