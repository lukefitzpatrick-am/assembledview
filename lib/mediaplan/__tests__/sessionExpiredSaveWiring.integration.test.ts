/**
 * ON-3 / SE-1 — create + edit must surface 401s. Does not change save writers.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, it } from "node:test"

const CREATE_PAGE = join(process.cwd(), "app/mediaplans/create/page.tsx")
const EDIT_PAGE = join(
  process.cwd(),
  "app/mediaplans/mba/[mba_number]/edit/page.tsx"
)
const DRAFT_HOOK = join(process.cwd(), "hooks/usePlanDraftSession.ts")
const SAVING_MODAL = join(process.cwd(), "components/ui/saving-modal.tsx")
const CLIENT_LAYOUT = join(process.cwd(), "components/ClientLayout.tsx")

describe("create + edit 401 save wiring", () => {
  // S3 batch 6: the 401 check lives in handlePlanSaveRefusal (app/mediaplans/_form/savePlanResponse.ts).
  const SHARED = join(process.cwd(), "app/mediaplans/_form/savePlanResponse.ts")

  it("both pages hand a refused save to the shared 401 check", () => {
    const shared = readFileSync(SHARED, "utf8")
    assert.match(shared, /from "@\/lib\/auth\/writeSessionExpiry"/)
    assert.match(shared, /isUnauthorizedStatus\s*\(\s*result\.status/)
    assert.match(shared, /applySessionExpiredToSaveItems/)
    assert.match(shared, /SESSION_EXPIRED_SAVE_MESSAGE/)
    assert.match(shared, /return "session_expired"/)
    for (const src of [readFileSync(CREATE_PAGE, "utf8"), readFileSync(EDIT_PAGE, "utf8")]) {
      assert.match(src, /if \(!saveResult\.ok\) \{\n\s+[\s\S]{0,80}(?:handlePlanSaveRefusal\(saveResult, |showCreateSaveRefusal\(saveResult\))/)
      assert.doesNotMatch(src, /(?:handlePlanSaveRefusal\(saveResult, |showCreateSaveRefusal\(saveResult\))[\s\S]{0,600}clearDirtyOnSaveSuccess/)
    }
  })

  it("create throws WriteSessionExpiredError on postgres 401 so handleSaveAll does not navigate", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    assert.match(createSrc, /if \(refusal === "session_expired"\) throw new WriteSessionExpiredError\(\)/)
    assert.match(
      createSrc,
      /if \(isWriteSessionExpiredError\(err\)\) \{\s*throw err/
    )
    assert.match(createSrc, /router\.push\(['"]\/mediaplans['"]\)/)
  })

  it("edit working-draft save uses the same 401 copy instead of the raw fetch message", () => {
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    assert.match(editSrc, /saveDraftNow\(\)/)
    assert.match(
      editSrc,
      /isWriteSessionExpiredError\(draftErr\)[\s\S]{0,400}SESSION_EXPIRED_SAVE_MESSAGE/
    )
  })

  it("B5: the Xano MBA PUT is gone from both pages (no second 401 path)", () => {
    const createSrc = readFileSync(CREATE_PAGE, "utf8")
    const editSrc = readFileSync(EDIT_PAGE, "utf8")
    for (const src of [createSrc, editSrc]) {
      assert.doesNotMatch(src, /versionResponse/)
      assert.doesNotMatch(src, /deferMasterVersionPublish/)
    }
  })
})

describe("draft write 401 + app banner", () => {
  it("persistServer interprets 401 via the shared helper (does not invent a new store)", () => {
    const hookSrc = readFileSync(DRAFT_HOOK, "utf8")
    assert.match(hookSrc, /throwIfWriteUnauthorized/)
    assert.match(hookSrc, /noteAuthenticatedWriteOk/)
  })

  it("SavingModal and ClientLayout surface the blocking copy / banner", () => {
    const modalSrc = readFileSync(SAVING_MODAL, "utf8")
    const layoutSrc = readFileSync(CLIENT_LAYOUT, "utf8")
    assert.match(modalSrc, /savingModalChromeForItems/)
    assert.match(layoutSrc, /SessionExpiredBanner/)
  })
})
