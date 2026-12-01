/**
 * The rule for a NEW client code (mbaidentifier), naming decision D3: 3 to 8 lower case
 * letters. Existing codes are never checked: their MBA numbers are already inside live
 * line ids. Shared codes (one code on several client rows, D4) stay allowed.
 * Also refuses a code that another code is this code plus digits (C-452): `acme` would
 * match `acme1`'s plan numbers (acme1001) in mbaNumberMatchesClientIdentifier.
 */
export const MBA_IDENTIFIER_RULE_MESSAGE =
  "Use 3 to 8 lower case letters, with no digits, spaces or punctuation (for example penfold)."

export const MBA_IDENTIFIER_RE = /^[a-z]{3,8}$/

/** Why a new code is refused, or null when it is fine. `existing` are the codes already in use. */
export function newMbaIdentifierProblem(raw: string, existing: readonly (string | null | undefined)[]): string | null {
  const id = raw.trim()
  if (!MBA_IDENTIFIER_RE.test(id)) return MBA_IDENTIFIER_RULE_MESSAGE
  const clash = existing
    .map((e) => String(e ?? "").trim().toLowerCase())
    .find((e) => e.length > id.length && e.startsWith(id) && /^\d+$/.test(e.slice(id.length)))
  return clash
    ? `"${id}" would also match the plan numbers of the existing code "${clash}". Pick another code.`
    : null
}
