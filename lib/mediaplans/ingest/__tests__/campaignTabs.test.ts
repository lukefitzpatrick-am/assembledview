/**
 * Q759 one tab per plan; Q758 bonus tabs listed as bonus.
 */
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import path from "node:path"
import test from "node:test"
import ExcelJS from "exceljs"
import { buildIngestReviewFromBuffer } from "../buildIngestReview"
import { loadSeedPublisherProfiles } from "../loadPublisherProfiles"
import { listOpenIngestReviewQuestions, TAB_QUESTION_ID } from "../ingestReviewQuestions"
import { parseReviewLoadGate } from "../parseReview"

const QMS = path.join(process.cwd(), "tests/fixtures/ava-plans/qms_strength-meals_esb-ooh.xlsx")
const ctx = { mbaNumber: null, mbaNumbers: [] }

/** The QMS fixture with its bonus tab renamed so it reads as a second paid campaign tab. */
async function twoPaidTabs(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load((await readFile(QMS)) as unknown as ExcelJS.Buffer)
  const bonus = wb.worksheets.find((ws) => ws.name.includes("Bonus"))
  assert.ok(bonus)
  bonus.name = "QMS_2027_Paid"
  return Buffer.from(await wb.xlsx.writeBuffer())
}

test("QMS file with one paid tab: no choice, bonus tab listed as bonus", async () => {
  const review = await buildIngestReviewFromBuffer(await readFile(QMS), loadSeedPublisherProfiles(), { skipAva: true })
  assert.equal(review.needs_tab_choice, false)
  assert.equal(review.sheet_name, "QMS_2026_Paid")
  const tabs = review.campaign_tabs ?? []
  assert.deepEqual(
    tabs.map((t) => [t.sheet_name, t.bonus]),
    [["QMS_2026_Paid", false], ["QMS_2026_Bonus", true]],
  )
  assert.equal(tabs[0]!.total_media_amount, 87500)
  assert.equal(review.proposal?.reconciliation.accept_ok, true)
  assert.ok(!listOpenIngestReviewQuestions(review, ctx).some((q) => q.id === TAB_QUESTION_ID))
})

test("two paid tabs: blocked until a tab is picked, and the only card is the tab card", async () => {
  const review = await buildIngestReviewFromBuffer(await twoPaidTabs(), loadSeedPublisherProfiles(), { skipAva: true })
  assert.equal(review.needs_tab_choice, true)
  assert.equal(review.proposal?.reconciliation.accept_ok, false)
  assert.match(review.proposal?.reconciliation.block_reason ?? "", /Pick which tab/)
  assert.equal(parseReviewLoadGate(review).ok, false)
  const cards = listOpenIngestReviewQuestions(review, ctx)
  assert.equal(cards.length, 1)
  assert.equal(cards[0]!.id, TAB_QUESTION_ID)
  assert.deepEqual(cards[0]!.options, ["QMS_2026_Paid", "QMS_2027_Paid"])
})

test("two paid tabs with a picked tab: reads only that tab", async () => {
  const review = await buildIngestReviewFromBuffer(await twoPaidTabs(), loadSeedPublisherProfiles(), {
    skipAva: true,
    pinnedSheetName: "QMS_2026_Paid",
  })
  assert.equal(review.needs_tab_choice, false)
  assert.equal(review.picked_sheet_name, "QMS_2026_Paid")
  assert.equal(review.sheet_name, "QMS_2026_Paid")
  assert.equal(review.proposal?.reconciliation.accept_ok, true)
  assert.equal(review.proposal?.reconciliation.file_stated_total, 87500)
})

test("a pinned name that is not a campaign tab is ignored", async () => {
  const review = await buildIngestReviewFromBuffer(await twoPaidTabs(), loadSeedPublisherProfiles(), {
    skipAva: true,
    pinnedSheetName: "Summary",
  })
  assert.equal(review.needs_tab_choice, true)
  assert.equal(review.picked_sheet_name ?? null, null)
})
