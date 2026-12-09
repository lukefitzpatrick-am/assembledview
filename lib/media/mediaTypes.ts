import { hexToArgb } from "@/lib/brand"
import { mediaTypeColour } from "@/lib/design/mediaFamilies"

export const MEDIA_TYPE_LABELS: Record<string, string> = {
  television: "Television",
  radio: "Radio",
  newspaper: "Newspaper",
  magazines: "Magazines",
  ooh: "OOH",
  cinema: "Cinema",
  digiDisplay: "Digital Display",
  digiAudio: "Digital Audio",
  digiVideo: "Digital Video",
  bvod: "BVOD",
  integration: "Integration",
  search: "Search",
  socialMedia: "Social Media",
  progDisplay: "Programmatic Display",
  progVideo: "Programmatic Video",
  progBvod: "Programmatic BVOD",
  progAudio: "Programmatic Audio",
  progOoh: "Programmatic OOH",
  influencers: "Influencers",
  production: "Production",
}

/** ARGB format (FF prefix) — used by Excel export, do NOT convert to CSS hex without auditing consumers.
 *  Values come from MEDIA_TYPE_COLOUR in lib/design/mediaFamilies.ts.
 */
export const MEDIA_TYPE_COLORS: Record<string, string> = {
  television: hexToArgb(mediaTypeColour("television")),
  radio: hexToArgb(mediaTypeColour("radio")),
  newspaper: hexToArgb(mediaTypeColour("newspaper")),
  magazines: hexToArgb(mediaTypeColour("magazines")),
  ooh: hexToArgb(mediaTypeColour("ooh")),
  cinema: hexToArgb(mediaTypeColour("cinema")),
  digiDisplay: hexToArgb(mediaTypeColour("digidisplay")),
  digiAudio: hexToArgb(mediaTypeColour("digiaudio")),
  digiVideo: hexToArgb(mediaTypeColour("digivideo")),
  bvod: hexToArgb(mediaTypeColour("bvod")),
  integration: hexToArgb(mediaTypeColour("integration")),
  search: hexToArgb(mediaTypeColour("search")),
  socialMedia: hexToArgb(mediaTypeColour("socialmedia")),
  progDisplay: hexToArgb(mediaTypeColour("progdisplay")),
  progVideo: hexToArgb(mediaTypeColour("progvideo")),
  progBvod: hexToArgb(mediaTypeColour("progbvod")),
  progAudio: hexToArgb(mediaTypeColour("progaudio")),
  progOoh: hexToArgb(mediaTypeColour("progooh")),
  influencers: hexToArgb(mediaTypeColour("influencers")),
  production: hexToArgb(mediaTypeColour("production")),
}
