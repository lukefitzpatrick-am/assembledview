import assert from "node:assert/strict"
import test from "node:test"

import { BRAND, hexToArgb } from "@/lib/brand"
import {
  CHART_PALETTE,
  CHANNEL_COLORS,
  DIVERGING_MIXED_STOPS,
  SEQUENTIAL_MIXED_STOPS,
  STATUS,
} from "@/lib/chart-theme"
import { FALLBACK_PALETTE, getMediaBadgeStyle } from "@/lib/charts/registry"
import {
  mediaTypeColour,
  MEDIA_FAMILY,
  MEDIA_TYPE_COLOUR,
  MEDIA_TYPE_FAMILY,
  type MediaFamily,
  type MediaTypeThemeKey,
} from "@/lib/design/mediaFamilies"
import { MEDIA_TYPE_COLORS } from "@/lib/media/mediaTypes"
import { mediaTypeTheme } from "@/lib/utils"
import {
  mediaTypeAccentTextStyle,
  mediaTypeLineItemBadgeStyle,
} from "@/lib/mediaplan/mediaTypeAccents"

const NEUTRAL_PILL = {
  backgroundColor: "var(--tone-neutral-bg)",
  color: "var(--tone-neutral-fg)",
  borderColor: "transparent",
}

function collectHex(value: unknown, into: Set<string>): void {
  if (typeof value === "string" && value.startsWith("#")) {
    into.add(value.toUpperCase())
    return
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value)) collectHex(nested, into)
  }
}

const BRAND_HEX = new Set<string>()
collectHex(BRAND, BRAND_HEX)

const DERIVED_RAMP_STOPS = new Set(
  [...SEQUENTIAL_MIXED_STOPS, ...DIVERGING_MIXED_STOPS].map((stop) => stop.toUpperCase()),
)

function isBrandOrRamp(value: string): boolean {
  const upper = value.toUpperCase()
  if (upper.startsWith("#")) return BRAND_HEX.has(upper) || DERIVED_RAMP_STOPS.has(upper)
  if (/^FF[0-9A-F]{6}$/.test(upper)) return BRAND_HEX.has(`#${upper.slice(2)}`)
  return false
}

test("every mediaTypeTheme key maps to a family and every family has a brand colour", () => {
  const themeKeys = Object.keys(mediaTypeTheme.colors)
  const familyKeys = Object.keys(MEDIA_TYPE_FAMILY)
  assert.deepEqual(themeKeys.toSorted(), familyKeys.toSorted())

  for (const key of themeKeys) {
    const themeKey = key as MediaTypeThemeKey
    const family = MEDIA_TYPE_FAMILY[themeKey]
    assert.ok(family)
    assert.equal(mediaTypeTheme.colors[themeKey], mediaTypeColour(themeKey))
    assert.equal(mediaTypeColour(themeKey), MEDIA_TYPE_COLOUR[themeKey])
  }
  for (const family of Object.keys(MEDIA_FAMILY) as MediaFamily[]) {
    assert.ok(Object.values(MEDIA_TYPE_COLOUR).includes(MEDIA_FAMILY[family].colour as never), family)
  }
})

function hexSaturation(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const light = (max + min) / 2
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * light - 1))
}

test("every media type has its own colour, none grey, none a status colour", () => {
  const values = Object.values(MEDIA_TYPE_COLOUR).map((hex) => hex.toUpperCase())
  assert.equal(new Set(values).size, values.length)
  const banned = [
    BRAND.functional.amber,
    BRAND.functional.coral,
    BRAND.colour.muted,
    BRAND.colour.mutedOnBlack,
    BRAND.colour.context,
    BRAND.colour.contextBlack,
    BRAND.colour.ink,
  ].map((hex) => hex.toUpperCase())
  for (const [key, hex] of Object.entries(MEDIA_TYPE_COLOUR)) {
    assert.equal(banned.includes(hex.toUpperCase()), false, key)
    assert.ok(hexSaturation(hex) >= 0.3, `${key} ${hex} reads as grey`)
  }
})

test("spot checks: television, socialmedia, progooh, newspaper, production", () => {
  assert.equal(MEDIA_TYPE_FAMILY.television, "video")
  assert.equal(mediaTypeColour("television"), BRAND.colour.forest)
  assert.equal(MEDIA_TYPE_FAMILY.socialmedia, "social")
  assert.equal(mediaTypeColour("socialmedia"), BRAND.colour.sky)
  assert.equal(MEDIA_TYPE_FAMILY.progooh, "out_of_home")
  assert.equal(mediaTypeColour("progooh"), MEDIA_TYPE_COLOUR.progooh)
  assert.equal(MEDIA_TYPE_FAMILY.newspaper, "print")
  assert.equal(mediaTypeColour("newspaper"), MEDIA_TYPE_COLOUR.newspaper)
  assert.equal(MEDIA_TYPE_COLORS.newspaper, hexToArgb(mediaTypeColour("newspaper")))
  assert.equal(MEDIA_TYPE_FAMILY.production, "production")
  assert.equal(mediaTypeColour("production"), MEDIA_TYPE_COLOUR.production)
  assert.equal(MEDIA_TYPE_COLORS.production, hexToArgb(mediaTypeColour("production")))
})

test("media colour is not text and the line badge is the neutral pill", () => {
  const text = mediaTypeAccentTextStyle("#B5D337")
  assert.equal(String(text.color).includes("#"), false)
  assert.deepEqual(mediaTypeLineItemBadgeStyle("#B5D337"), {
    backgroundColor: "var(--tone-neutral-bg)",
    color: "var(--tone-neutral-fg)",
  })
})

test("getMediaBadgeStyle is the neutral pill for known, empty, and unknown", () => {
  assert.deepEqual(getMediaBadgeStyle("Television"), NEUTRAL_PILL)
  assert.deepEqual(getMediaBadgeStyle(""), NEUTRAL_PILL)
  assert.deepEqual(getMediaBadgeStyle("Unknown thing"), NEUTRAL_PILL)
})

test("chart colours are brand values, a ramp stop, or the media type palette", () => {
  const values = [...CHART_PALETTE, ...FALLBACK_PALETTE, ...Object.values(STATUS)]
  for (const value of values) {
    assert.equal(isBrandOrRamp(value), true, value)
  }
  const palette = new Set(Object.values(MEDIA_TYPE_COLOUR).map((hex) => hex.toUpperCase()))
  for (const value of Object.values(CHANNEL_COLORS)) assert.ok(palette.has(value.toUpperCase()), value)
  for (const argb of Object.values(MEDIA_TYPE_COLORS)) assert.ok(palette.has(`#${argb.slice(2)}`), argb)
  assert.equal(MEDIA_TYPE_COLORS.television, hexToArgb(mediaTypeColour("television")))
  assert.equal(MEDIA_TYPE_COLORS.socialMedia, hexToArgb(mediaTypeColour("socialmedia")))
  assert.equal(MEDIA_TYPE_COLORS.progOoh, hexToArgb(mediaTypeColour("progooh")))
})
