/**
 * Plan line channel to the shared media family (lib/design/mediaFamilies.ts),
 * for the wall screen's live-by-channel slide. `satisfies Record<LineChannel, …>`
 * makes a new channel fail typecheck here until it is mapped (BLAST-RADIUS,
 * adding a channel).
 */
import type { LineChannel } from "@/db/schema/lineChannelValues"
import type { MediaFamily } from "@/lib/design/mediaFamilies"

export const SCREEN_CHANNEL_FAMILY = {
  television: "video",
  radio: "audio",
  cinema: "video",
  newspaper: "print",
  magazines: "print",
  ooh: "out_of_home",
  prog_display: "search_display",
  prog_video: "video",
  prog_audio: "audio",
  prog_bvod: "video",
  prog_ooh: "out_of_home",
  digi_display: "search_display",
  digi_video: "video",
  digi_audio: "audio",
  digi_bvod: "video",
  social: "social",
  search: "search_display",
  influencers: "social",
  integrations: "production",
  production: "production",
} as const satisfies Record<LineChannel, MediaFamily>

export function screenFamilyOf(channel: string): MediaFamily | null {
  return (SCREEN_CHANNEL_FAMILY as Record<string, MediaFamily>)[channel] ?? null
}
