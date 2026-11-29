/**
 * Find a plan line id (`{mba}{CODE}{n}`, see lineItemIds.ts) inside a platform name.
 * Pure and client-safe. The Match tab, the Unmapped list and the Snowflake views
 * (DV360, Taboola, platform spend) use the same rule.
 *
 * An MBA is a letter, then letters or digits, then exactly 3 digits: any length,
 * so penfold020, mitchwin001, m1traf001 and iwd2026001 all read whole. The old
 * rule allowed 3 to 6 letters and read penfold020pv1 as enfold020pv1.
 *
 * A name is split into segments on anything that is not a letter or digit. Only a
 * whole segment can be an id, so a shorter id inside a longer token never matches
 * (golf001pd1 is not read out of gogolf001pd1). One exception: a segment that starts
 * with an id and runs straight on into letters (hartm001pd2v2, hartm001pd2copy) is
 * read as that id, as the old rule did.
 */

/** Line codes, longest first so PROD wins over PD. Includes legacy ML. */
export const LINE_ID_CODES = "prod|pb|pa|pd|po|pv|ml|tv|np|sm|ra|mg|cn|dd|da|dv|bv|it|se|oh|in"
const MBA = "[a-z][a-z0-9]*?\\d{3}"
const CODED_RE = new RegExp(`^(${MBA})(${LINE_ID_CODES})(\\d+)$`)
// No-code ids are pre-May 2026, when every MBA was letters then digits; letters only here,
// or iwd2026001 (a bare MBA) would read as MBA iwd2026, line 1.
const NO_CODE_RE = /^([a-z]+\d{3})(\d{1,3})$/
const MBA_SEGMENT_RE = /^[a-z][a-z0-9]*\d{3}$/
const MBA_PREFIX_RE = /^([a-z]+\d{3})(?!\d)/
// Same as the views' name_seg: an id at the start of a segment with letters glued on after it.
const GLUED_ID_RE = new RegExp(`^([a-z][a-z0-9]*\\d{3}(?:${LINE_ID_CODES})\\d+)[a-z]`)

export type ParsedLineId = { mba: string; code: string | null; num: number }

/** `penfold020pv1` → { mba: "penfold020", code: "pv", num: 1 }; `hartm0011` → code null. */
export function parseLineId(raw: string | null | undefined): ParsedLineId | null {
  const id = String(raw ?? "").trim().toLowerCase()
  if (!id) return null
  const coded = id.match(CODED_RE)
  if (coded) return { mba: coded[1]!, code: coded[2]!, num: Number(coded[3]) }
  const bare = id.match(NO_CODE_RE)
  if (bare) return { mba: bare[1]!, code: null, num: Number(bare[2]) }
  return null
}

/** Lower case segments of a name, split on anything but a-z and 0-9; a glued id segment gives the id. */
export function nameSegments(name: string | null | undefined): string[] {
  return String(name ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((s) => s.match(GLUED_ID_RE)?.[1] ?? s)
}

/** Every coded line id shaped segment in a name, in order, no repeats. */
export function lineIdTokensInName(name: string | null | undefined): string[] {
  return [...new Set(nameSegments(name).filter((s) => CODED_RE.test(s)))]
}

/** The last coded line id shaped segment (house style puts the id last), or null. Shape only, no lookup. */
export function lineIdShapeInName(name: string | null | undefined): string | null {
  return lineIdTokensInName(name).at(-1) ?? null
}

/**
 * The published line id a name carries, wherever it sits. `published` holds
 * lower case ids. Exactly one published segment wins; two different published
 * ids in one name is ambiguous and gives null (the delivery stays unmatched).
 */
export function publishedLineIdInName(
  name: string | null | undefined,
  published: ReadonlySet<string>,
): string | null {
  const hits = [...new Set(nameSegments(name).filter((s) => published.has(s)))]
  return hits.length === 1 ? hits[0]! : null
}

/** MBA shaped tokens in free text (the MBA prefix of each segment), lower case, in order. */
export function mbaTokensInText(text: string | null | undefined): string[] {
  const out: string[] = []
  for (const seg of nameSegments(text)) {
    const mba = parseLineId(seg)?.mba ?? (MBA_SEGMENT_RE.test(seg) ? seg : seg.match(MBA_PREFIX_RE)?.[1])
    if (mba && !out.includes(mba)) out.push(mba)
  }
  return out
}
