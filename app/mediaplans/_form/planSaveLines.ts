import type { FeeLoading } from "@/lib/finance/campaignFinancials.types"
import { stampClientFeePctOnLineItems } from "@/lib/finance/stampClientFeePctOnLineItems"
import { MEDIA_TYPE_ID_CODES } from "@/lib/mediaplan/lineItemIds"
import { assignStableLineItemNumbers, type LineItemWithIdentity } from "@/lib/mediaplan/lineItemOrder"

import { PLAN_CHANNEL_FORM_FLAG, PLAN_CHANNEL_KEYS, type PlanChannelKey, type PlanChannelRecord } from "./planChannels"

/**
 * The save lines and channel flags both plan pages send (S3 A3b): each
 * channel's lines with stable numbers and the client fee percent, and the
 * channel flags in both spellings the save reads.
 */

/** The line id code per billing key (`lineItemIds.ts` names some channels differently). */
const LINE_ID_CODE: PlanChannelRecord<(typeof MEDIA_TYPE_ID_CODES)[keyof typeof MEDIA_TYPE_ID_CODES]> = {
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

/** Every channel's lines for the save: stable line numbers under `mbaNumber`, then the fee percent. */
export function planChannelSaveSnapshots<T extends LineItemWithIdentity>(
  channels: PlanChannelRecord<{ mediaLineItems: T[] }>,
  mbaNumber: string,
  feeLoading: FeeLoading
): PlanChannelRecord<Array<T & { feePct: number }>> {
  return Object.fromEntries(
    PLAN_CHANNEL_KEYS.map((key: PlanChannelKey) => [
      key,
      stampClientFeePctOnLineItems(
        assignStableLineItemNumbers(channels[key].mediaLineItems, mbaNumber, LINE_ID_CODE[key]) as Array<T & Record<string, unknown>>,
        key,
        feeLoading
      ),
    ])
  ) as unknown as PlanChannelRecord<Array<T & { feePct: number }>>
}

/** The channel flags a save sends, in both spellings the save reads (Production is on when it has lines). */
export function planSaveChannelFlags(
  fv: Partial<Record<(typeof PLAN_CHANNEL_FORM_FLAG)[PlanChannelKey], unknown>>,
  productionOn: boolean
) {
  const on = (flag: (typeof PLAN_CHANNEL_FORM_FLAG)[PlanChannelKey]) => Boolean(fv[flag])
  return {
    mp_television: on("mp_television"),
    mp_radio: on("mp_radio"),
    mp_newspaper: on("mp_newspaper"),
    mp_magazines: on("mp_magazines"),
    mp_ooh: on("mp_ooh"),
    mp_cinema: on("mp_cinema"),
    mp_digidisplay: on("mp_digidisplay"),
    mp_digiaudio: on("mp_digiaudio"),
    mp_digivideo: on("mp_digivideo"),
    mp_bvod: on("mp_bvod"),
    mp_integration: on("mp_integration"),
    mp_search: on("mp_search"),
    mp_socialmedia: on("mp_socialmedia"),
    mp_progdisplay: on("mp_progdisplay"),
    mp_progvideo: on("mp_progvideo"),
    mp_progbvod: on("mp_progbvod"),
    mp_progaudio: on("mp_progaudio"),
    mp_progooh: on("mp_progooh"),
    mp_influencers: on("mp_influencers"),
    mp_production: productionOn,
    television: on("mp_television"),
    radio: on("mp_radio"),
    newspaper: on("mp_newspaper"),
    magazines: on("mp_magazines"),
    ooh: on("mp_ooh"),
    cinema: on("mp_cinema"),
    digi_display: on("mp_digidisplay"),
    digi_audio: on("mp_digiaudio"),
    digi_video: on("mp_digivideo"),
    digi_bvod: on("mp_bvod"),
    integrations: on("mp_integration"),
    search: on("mp_search"),
    social: on("mp_socialmedia"),
    prog_display: on("mp_progdisplay"),
    prog_video: on("mp_progvideo"),
    prog_bvod: on("mp_progbvod"),
    prog_audio: on("mp_progaudio"),
    prog_ooh: on("mp_progooh"),
    influencers: on("mp_influencers"),
    production: productionOn,
  }
}
