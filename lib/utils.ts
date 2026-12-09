import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

import { mediaTypeColour, type MediaTypeThemeKey } from "@/lib/design/mediaFamilies"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const mediaTypeTheme = {
  colors: {
    television: mediaTypeColour("television"),
    radio: mediaTypeColour("radio"),
    newspaper: mediaTypeColour("newspaper"),
    magazines: mediaTypeColour("magazines"),
    ooh: mediaTypeColour("ooh"),
    cinema: mediaTypeColour("cinema"),
    digidisplay: mediaTypeColour("digidisplay"),
    digiaudio: mediaTypeColour("digiaudio"),
    digivideo: mediaTypeColour("digivideo"),
    bvod: mediaTypeColour("bvod"),
    integration: mediaTypeColour("integration"),
    search: mediaTypeColour("search"),
    socialmedia: mediaTypeColour("socialmedia"),
    progdisplay: mediaTypeColour("progdisplay"),
    progvideo: mediaTypeColour("progvideo"),
    progbvod: mediaTypeColour("progbvod"),
    progaudio: mediaTypeColour("progaudio"),
    progooh: mediaTypeColour("progooh"),
    influencers: mediaTypeColour("influencers"),
    production: mediaTypeColour("production"),
  } satisfies Record<MediaTypeThemeKey, string>,
}

