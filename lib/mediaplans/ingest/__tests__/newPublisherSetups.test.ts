/**
 * Cartology and Jolt set-ups (Q760): bonus rows by label, Jolt's unlabelled
 * total row is the stated total, never a line. Totals match published plans.
 */
import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { buildIngestReviewFromFile } from "../buildIngestReview"
import { loadSeedPublisherProfiles } from "../loadPublisherProfiles"
import { stampProposalForSave } from "../stampProposalForSave"

const FIX = path.join(process.cwd(), "tests/fixtures/ava-plans")

async function read(file: string, tab: string) {
  const review = await buildIngestReviewFromFile(path.join(FIX, file), loadSeedPublisherProfiles(), {
    skipAva: true,
    pinnedSheetName: tab,
  })
  const proposal = review.proposal!
  const media = proposal.line_items.map((li) => li.bursts.reduce((s, b) => s + b.media_amount, 0))
  const buyTypes = stampProposalForSave(proposal, "TEST001").lineItems.map((li) => li.buyType)
  return { review, proposal, media, buyTypes }
}

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100

for (const [tab, total] of [
  ["Collections Release", 30525],
  ["Father's Day", 8325],
  ["Holiday by Troye", 29250],
] as const) {
  test(`Cartology ${tab}: $${total}, GTD and STA rows are bonus`, async () => {
    const { review, proposal, media, buyTypes } = await read("cartology_penfolds_h1-fy27.xlsx", tab)
    assert.equal(review.detected_publisher, "Cartology")
    assert.equal(proposal.reconciliation.accept_ok, true)
    assert.equal(proposal.reconciliation.file_stated_total, total)
    assert.equal(sum(media), total)
    assert.deepEqual(buyTypes.slice(-2), ["bonus", "bonus"])
    assert.deepEqual(media.slice(-2), [0, 0])
  })
}

for (const [tab, total] of [
  ["Penfolds - Collections Release ", 21999.6],
  ["Penfolds - Fathers Day - V2", 6000],
  ["Penfolds - Holiday by Troye", 25200],
] as const) {
  test(`Jolt ${tab.trim()}: $${total}, total row is not a line`, async () => {
    const { review, proposal, media, buyTypes } = await read("jolt_penfolds_h1-fy27.xlsx", tab)
    assert.equal(review.detected_publisher, "Jolt")
    assert.equal(proposal.reconciliation.accept_ok, true)
    assert.equal(proposal.reconciliation.file_stated_total, total)
    assert.equal(proposal.reconciliation.file_stated_source, "stated_cell")
    assert.equal(proposal.line_items.length, 3)
    assert.equal(sum(media), total)
    assert.equal(buyTypes[2], "bonus")
  })
}
