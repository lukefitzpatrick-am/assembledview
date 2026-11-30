/**
 * S3 A3b: both plan pages build their save lines and channel flags here.
 * Pinned against the per-channel calls each page made before.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { stampClientFeePctOnLineItems } from "@/lib/finance/stampClientFeePctOnLineItems"
import { MEDIA_TYPE_ID_CODES } from "@/lib/mediaplan/lineItemIds"
import { assignStableLineItemNumbers } from "@/lib/mediaplan/lineItemOrder"

import { PLAN_CHANNEL_FORM_FLAG, PLAN_CHANNEL_KEYS, type PlanChannelRecord } from "../planChannels"
import { planChannelSaveSnapshots, planSaveChannelFlags } from "../planSaveLines"

type Line = { line_item?: number; line_item_id?: string; budget: string }

const OLD_CODE: Record<string, (typeof MEDIA_TYPE_ID_CODES)[keyof typeof MEDIA_TYPE_ID_CODES]> = {
  television: MEDIA_TYPE_ID_CODES.television,
  radio: MEDIA_TYPE_ID_CODES.radio,
  newspaper: MEDIA_TYPE_ID_CODES.newspaper,
  magazines: MEDIA_TYPE_ID_CODES.magazines,
  ooh: MEDIA_TYPE_ID_CODES.ooh,
  cinema: MEDIA_TYPE_ID_CODES.cinema,
  digiDisplay: MEDIA_TYPE_ID_CODES.digitalDisplay,
  digiAudio: MEDIA_TYPE_ID_CODES.digitalAudio,
  digiVideo: MEDIA_TYPE_ID_CODES.digitalVideo,
  bvod: MEDIA_TYPE_ID_CODES.bvod,
  integration: MEDIA_TYPE_ID_CODES.integration,
  production: MEDIA_TYPE_ID_CODES.production,
  search: MEDIA_TYPE_ID_CODES.search,
  socialMedia: MEDIA_TYPE_ID_CODES.socialMedia,
  progDisplay: MEDIA_TYPE_ID_CODES.progDisplay,
  progVideo: MEDIA_TYPE_ID_CODES.progVideo,
  progBvod: MEDIA_TYPE_ID_CODES.progBVOD,
  progAudio: MEDIA_TYPE_ID_CODES.progAudio,
  progOoh: MEDIA_TYPE_ID_CODES.progOOH,
  influencers: MEDIA_TYPE_ID_CODES.influencers,
}

test("each channel's lines match the per-channel calls the pages made", () => {
  const channels = Object.fromEntries(
    PLAN_CHANNEL_KEYS.map((key, i) => [
      key,
      { mediaLineItems: [{ budget: "100" }, { line_item: 3, budget: String(i) }] as Line[] },
    ])
  ) as PlanChannelRecord<{ mediaLineItems: Line[] }>
  const feeLoading = { feetelevision: 12, feesearch: 9.5, feeprogaudio: 4 }
  const out = planChannelSaveSnapshots(channels, "ACM001", feeLoading)
  assert.deepEqual(Object.keys(out).sort(), [...PLAN_CHANNEL_KEYS].sort())
  for (const key of PLAN_CHANNEL_KEYS) {
    const before = stampClientFeePctOnLineItems(
      assignStableLineItemNumbers(channels[key].mediaLineItems, "ACM001", OLD_CODE[key]!),
      key,
      feeLoading
    )
    assert.deepEqual(out[key], before, key)
  }
  assert.match(String(out.digiDisplay[0]!.line_item_id), /DD/)
  assert.match(String(out.progOoh[0]!.line_item_id), /PO/)
})

test("the channel flags carry both spellings, and Production follows its own rule", () => {
  const fv = { mp_television: true, mp_socialmedia: true, mp_progooh: 1, mp_bvod: false }
  const flags = planSaveChannelFlags(fv, true)
  assert.equal(flags.mp_television, true)
  assert.equal(flags.television, true)
  assert.equal(flags.mp_socialmedia, true)
  assert.equal(flags.social, true)
  assert.equal(flags.prog_ooh, true)
  assert.equal(flags.digi_bvod, false)
  assert.equal(flags.mp_production, true)
  assert.equal(flags.production, true)
  assert.equal(planSaveChannelFlags({}, false).production, false)
  assert.equal(Object.keys(flags).length, 40)
  for (const flag of Object.values(PLAN_CHANNEL_FORM_FLAG)) assert.ok(flag in flags, flag)
})
