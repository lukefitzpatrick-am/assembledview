import { BRAND } from "@/lib/brand"

export type MediaFamily =
  | "video"
  | "social"
  | "search_display"
  | "out_of_home"
  | "audio"
  | "print"
  | "production"

/**
 * The one media type palette. Change a type's colour here and every screen, chart and export follows.
 * Hue is the family (green video, lime search and display, blue social, indigo out of home,
 * violet audio, plum print, teal production). Within a family, traditional and direct buys
 * are deeper and programmatic is lighter. Amber and coral stay status only.
 */
export const MEDIA_TYPE_COLOUR = {
  television: BRAND.colour.forest,
  cinema: "#0F7564",
  bvod: "#2E8B62",
  digivideo: "#36A85C",
  progvideo: "#7DC584",
  progbvod: "#8FD0BC",
  search: BRAND.colour.lime,
  digidisplay: "#6A8C14",
  progdisplay: "#8AAE22",
  socialmedia: BRAND.colour.sky,
  influencers: "#2384C4",
  ooh: "#4B56C0",
  progooh: "#8893E3",
  radio: "#6B3FB3",
  digiaudio: "#9066D4",
  progaudio: "#B89BEB",
  newspaper: "#A33B78",
  magazines: "#D075AC",
  production: "#1D8A8A",
  integration: "#4FB8B0",
} as const

/** Family label and its lead colour (the design system legend). */
export const MEDIA_FAMILY: Record<MediaFamily, { label: string; colour: string }> = {
  video: { label: "Video and TV", colour: MEDIA_TYPE_COLOUR.television },
  social: { label: "Social and creators", colour: MEDIA_TYPE_COLOUR.socialmedia },
  search_display: { label: "Search and display", colour: MEDIA_TYPE_COLOUR.search },
  out_of_home: { label: "Out of home", colour: MEDIA_TYPE_COLOUR.ooh },
  audio: { label: "Audio", colour: MEDIA_TYPE_COLOUR.radio },
  print: { label: "Print", colour: MEDIA_TYPE_COLOUR.newspaper },
  production: { label: "Production and integration", colour: MEDIA_TYPE_COLOUR.production },
}

/**
 * Key list for `mediaTypeTheme.colors`. `lib/utils.ts` satisfies this type.
 * A missing or extra key fails typecheck there. This module does not import `lib/utils.ts`.
 */
export const MEDIA_TYPE_FAMILY = {
  television: "video",
  bvod: "video",
  cinema: "video",
  digivideo: "video",
  progvideo: "video",
  progbvod: "video",
  socialmedia: "social",
  influencers: "social",
  search: "search_display",
  digidisplay: "search_display",
  progdisplay: "search_display",
  ooh: "out_of_home",
  progooh: "out_of_home",
  radio: "audio",
  digiaudio: "audio",
  progaudio: "audio",
  newspaper: "print",
  magazines: "print",
  production: "production",
  integration: "production",
} as const satisfies Record<keyof typeof MEDIA_TYPE_COLOUR, MediaFamily>

export type MediaTypeThemeKey = keyof typeof MEDIA_TYPE_FAMILY

export function mediaTypeColour(mediaTypeThemeKey: MediaTypeThemeKey): string {
  return MEDIA_TYPE_COLOUR[mediaTypeThemeKey]
}

/** Non-media series and unknown-entity fallbacks. Not a per-channel hue. */
export const BRAND_SERIES: readonly string[] = [
  BRAND.colour.forest,
  BRAND.colour.sky,
  BRAND.colour.lime,
  BRAND.colour.forestLight,
  BRAND.colour.muted,
  BRAND.colour.context,
  BRAND.colour.mutedOnBlack,
  BRAND.colour.contextBlack,
]
