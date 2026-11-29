/**
 * `clients.client_name_aliases`: other names a client goes by. Fireflies
 * matches meeting titles on them and the relabel Match tab joins warehouse
 * campaigns on them, so both read the column through `parseClientNameAliases`.
 */
import { normaliseAttributionText, titleContainsPhrase } from "@/lib/fireflies/titleClients"

/** The stored aliases: trimmed non-blank strings, first spelling kept for each (case-insensitive). */
export function parseClientNameAliases(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (typeof raw !== "string") continue
    const alias = raw.trim()
    const key = alias.toLowerCase()
    if (!alias || seen.has(key)) continue
    seen.add(key)
    out.push(alias)
  }
  return out
}

/** S5b (C-388): the shortest supplier campaign name that may become a client alias. */
const CLIENT_ALIAS_MIN_LENGTH = 8

/**
 * C-435 (Luke, 29 Nov 2026, defaults, option B): words that name no client.
 * A campaign name made only of these (after case and punctuation go, and
 * letters split from digits) is refused as an alias, because meetings with
 * those words in the title would file against the client. Whole tokens only:
 * "test" refuses "WIP_Test_2026", never "Testament_2026". Every all-digit
 * token (a year, a number) counts as one of these too. Keep the list short:
 * a word here blocks every name built only from such words.
 */
const CLIENT_ALIAS_STOP_WORDS: ReadonlySet<string> = new Set([
  // Always-on and work state
  "always", "on", "alwayson", "evergreen", "bau", "wip", "test", "testing", "draft", "new",
  // Objective and funnel
  "brand", "branding", "awareness", "consideration", "conversion", "conversions",
  "prospecting", "retargeting", "remarketing", "performance",
  // Media words
  "paid", "media", "paidmedia", "campaign", "digital", "social", "search", "display", "video",
  // Periods: Q1 to Q4, H1 and H2, FY26 (split into letters and digits), months
  "q", "h", "fy", "jan", "january", "feb", "february", "mar", "march", "apr", "april", "may",
  "jun", "june", "jul", "july", "aug", "august", "sep", "sept", "september", "oct", "october",
  "nov", "november", "dec", "december",
])

/** C-435: true when every token of the name is a stop word or all digits. */
export function isGenericCampaignName(name: string): boolean {
  const tokens = normaliseAttributionText(name)
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .split(" ")
    .filter(Boolean)
  return tokens.length > 0 && tokens.every((t) => /^\d+$/.test(t) || CLIENT_ALIAS_STOP_WORDS.has(t))
}

/**
 * S5b (C-388, Luke S5 Q2 option A): why a supplier campaign name may not
 * become this client's alias, or null when it may. It needs 8 or more
 * characters with a digit or a separator, so a short generic name
 * ("Prospecting") is refused. Fireflies matches titles after
 * `normaliseAttributionText` (case and punctuation gone), so the rest of the
 * rule compares that form: a name that holds, or sits inside, another
 * client's title phrase (name, name word, MBA identifier, alias or seed) is
 * refused, because meetings and delivery would file against both. C-435: a
 * name made only of generic campaign words (`isGenericCampaignName`) is refused.
 */
export function clientAliasRefusal(
  name: string,
  ownAliases: readonly string[],
  otherClientPhrases: readonly string[],
): string | null {
  const alias = name.trim()
  if (!alias) return "This delivery has no campaign name to save."
  if (alias.length < CLIENT_ALIAS_MIN_LENGTH) {
    return `"${alias}" is shorter than ${CLIENT_ALIAS_MIN_LENGTH} characters, so it could match other clients.`
  }
  if (!/[0-9_\-|/.:+#]/.test(alias)) {
    return `"${alias}" has no digit or separator (such as _ - | / .), so it could be a generic name.`
  }
  if (isGenericCampaignName(alias)) {
    return `"${alias}" is made only of generic campaign words (such as always on, WIP, Q1, 2026), so it could match other clients.`
  }
  const key = normaliseAttributionText(alias)
  if (ownAliases.some((a) => normaliseAttributionText(a) === key)) return `"${alias}" is already this client's alias.`
  const clash = otherClientPhrases.find((p) => p && (titleContainsPhrase(key, p) || titleContainsPhrase(p, key)))
  if (clash) {
    return `"${alias}" clashes with "${clash}", another client's name or alias (meeting titles ignore case and punctuation).`
  }
  return null
}
