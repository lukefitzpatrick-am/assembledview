import type { SeedLineFeesMediaConfig } from "@/lib/billing/seedLineFees"
import type { BillingBurst } from "@/lib/billing/types"
import { findLinesWithOverlappingBursts, type BurstOverlapLineInput } from "@/lib/mediaplan/burstOverlapLines"

/**
 * The plan form's channels by billing key, with the form flag that turns each
 * on (B52, S33 A). Both plan pages map their channel state through this, so a
 * record of channel state is complete by type.
 */
export const PLAN_CHANNEL_FORM_FLAG = {
  television: "mp_television",
  radio: "mp_radio",
  newspaper: "mp_newspaper",
  magazines: "mp_magazines",
  ooh: "mp_ooh",
  cinema: "mp_cinema",
  digiDisplay: "mp_digidisplay",
  digiAudio: "mp_digiaudio",
  digiVideo: "mp_digivideo",
  bvod: "mp_bvod",
  integration: "mp_integration",
  production: "mp_production",
  search: "mp_search",
  socialMedia: "mp_socialmedia",
  progDisplay: "mp_progdisplay",
  progVideo: "mp_progvideo",
  progBvod: "mp_progbvod",
  progAudio: "mp_progaudio",
  progOoh: "mp_progooh",
  influencers: "mp_influencers",
} as const

export type PlanChannelKey = keyof typeof PLAN_CHANNEL_FORM_FLAG

/** Every channel's billing key, in form order. */
export const PLAN_CHANNEL_KEYS = Object.keys(PLAN_CHANNEL_FORM_FLAG) as PlanChannelKey[]

/** Form flag (`mp_tv`) to billing key, the inverse of the map above. */
export const mediaKeyMap: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PLAN_CHANNEL_FORM_FLAG).map(([key, flag]) => [flag, key])
)

/** One value per channel: a missing channel is a type error. */
export type PlanChannelRecord<T> = Record<PlanChannelKey, T>

/**
 * Edit: the loaded line states (the `initial` writers after a save), by the
 * page's state names. The lines as loaded, before the editor renumbers them.
 */
type LoadedLineStates<T> = {
  televisionLineItems: T
  radioLineItems: T
  newspaperLineItems: T
  magazinesLineItems: T
  oohLineItems: T
  cinemaLineItems: T
  digiDisplayLineItems: T
  digiAudioLineItems: T
  digiVideoLineItems: T
  bvodLineItems: T
  integrationLineItems: T
  searchLineItems: T
  socialMediaLineItems: T
  progDisplayLineItems: T
  progVideoLineItems: T
  progBvodLineItems: T
  progAudioLineItems: T
  progOohLineItems: T
  influencersLineItems: T
  productionLineItems: T
}

/**
 * Edit: the loaded lines by billing key. One map feeds the B35 (MB-40) alias
 * number check and the B21fix (MB-33) old partial MBA reconcile, so a key
 * paired with the wrong state breaks both.
 */
export function loadedLinesByBillingKey<T>(s: LoadedLineStates<T>): PlanChannelRecord<T> {
  return {
    television: s.televisionLineItems,
    radio: s.radioLineItems,
    newspaper: s.newspaperLineItems,
    magazines: s.magazinesLineItems,
    ooh: s.oohLineItems,
    cinema: s.cinemaLineItems,
    digiDisplay: s.digiDisplayLineItems,
    digiAudio: s.digiAudioLineItems,
    digiVideo: s.digiVideoLineItems,
    bvod: s.bvodLineItems,
    integration: s.integrationLineItems,
    search: s.searchLineItems,
    socialMedia: s.socialMediaLineItems,
    progDisplay: s.progDisplayLineItems,
    progVideo: s.progVideoLineItems,
    progBvod: s.progBvodLineItems,
    progAudio: s.progAudioLineItems,
    progOoh: s.progOohLineItems,
    influencers: s.influencersLineItems,
    production: s.productionLineItems,
  }
}

/**
 * The channels the fee seed and billing read: on in the form and with lines,
 * in this order (television first, production after integration).
 */
export function planFeeSeedConfigs(
  lineItemsByKey: PlanChannelRecord<SeedLineFeesMediaConfig["lineItems"]>,
  burstsByKey: PlanChannelRecord<BillingBurst[]>,
  flagOn: (flag: string) => boolean
): SeedLineFeesMediaConfig[] {
  return PLAN_CHANNEL_KEYS
    .map((billingKey) => ({ billingKey, lineItems: lineItemsByKey[billingKey], containerBursts: burstsByKey[billingKey] }))
    .filter((c) => flagOn(PLAN_CHANNEL_FORM_FLAG[c.billingKey]) && c.lineItems.length > 0)
}

/**
 * B35 (switch `burst_overlap_warning`): lines with overlapping bursts, every
 * channel, production last. Off: none. Warn only, never a save stop.
 */
export function planBurstOverlapLines(on: boolean, lineItemsByKey: PlanChannelRecord<readonly BurstOverlapLineInput[]>) {
  if (!on) return []
  const { production, ...rest } = lineItemsByKey
  return findLinesWithOverlappingBursts({ ...rest, production })
}
