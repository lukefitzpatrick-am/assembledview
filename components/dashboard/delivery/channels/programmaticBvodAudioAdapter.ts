import type { ChannelSectionData } from "./types"
import { buildProgrammaticChannelSection } from "./programmaticAdapterShared"
import type { buildProgrammaticVideoSection } from "./programmaticVideoAdapter"

/** Same inputs as the video section, minus its line bucket. */
type SharedInput = Omit<Parameters<typeof buildProgrammaticVideoSection>[0], "progVideoLineItems">

/**
 * Programmatic BVOD and Programmatic Audio. Both read like prog video: CM360
 * lines (Quantcast, Listnr) consume ad-serving rows, DSP lines the DSP channel.
 * Only the title, the fee key and (audio) the curve differ.
 */
export function buildProgrammaticBvodSection(
  input: SharedInput & { progBvodLineItems: unknown[] | undefined },
): ChannelSectionData | null {
  const { progBvodLineItems, ...rest } = input
  return buildProgrammaticChannelSection({
    ...rest,
    key: "programmatic-bvod",
    title: "Programmatic – BVOD",
    snowflakeChannel: "programmatic-video",
    mediaCurveKey: "progvideo",
    curveMetric: "views",
    lineFamily: "prog_bvod",
    feeMediaType: "progBvod",
    rawLineItems: progBvodLineItems,
  })
}

export function buildProgrammaticAudioSection(
  input: SharedInput & { progAudioLineItems: unknown[] | undefined },
): ChannelSectionData | null {
  const { progAudioLineItems, ...rest } = input
  return buildProgrammaticChannelSection({
    ...rest,
    key: "programmatic-audio",
    title: "Programmatic – Audio",
    snowflakeChannel: "programmatic-display",
    mediaCurveKey: "progdisplay",
    curveMetric: "clicks",
    lineFamily: "prog_audio",
    feeMediaType: "progAudio",
    rawLineItems: progAudioLineItems,
  })
}
