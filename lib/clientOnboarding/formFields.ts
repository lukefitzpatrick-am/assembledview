/**
 * The client information form's answers with no client column (Q890 to Q897): keys, labels
 * and checks. No jszip here, so the Onboarding tab can import it.
 */
export const ENTITY_TYPES = ["Pty Ltd company", "Public company", "Trust", "Partnership", "Sole trader", "Government body", "Incorporated association or charity", "Other"] as const

/** Answers with no client column. Kept as typed (after the checks below) in client_onboarding_forms. */
export const FORM_EXTRAS = [
  ["trading_name", "Trading name"],
  ["acn", "ACN"],
  ["entity_type", "Type of entity"],
  ["signatory_name", "Signs the agreement"],
  ["signatory_title", "Signatory's position"],
  ["signatory_email", "Signatory's email"],
  ["po_required", "Purchase order needed on invoices"],
  ["invoice_notes", "Invoice notes"],
  ["years_trading", "Years trading"],
  ["spend_3_months", "Expected media spend, first 3 months"],
  ["spend_12_months", "Expected media spend, first 12 months"],
] as const

export type FormExtraKey = (typeof FORM_EXTRAS)[number][0]
export type FormAnswers = Partial<Record<FormExtraKey, string>>
export const FORM_EXTRA_LABEL = Object.fromEntries(FORM_EXTRAS) as Record<FormExtraKey, string>
const EXTRA_KEYS = new Set<string>(FORM_EXTRAS.map(([k]) => k))
export const isFormExtraKey = (v: unknown): v is FormExtraKey => typeof v === "string" && EXTRA_KEYS.has(v)

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const dollars = (v: string) => {
  const n = Number(v.replace(/[$,\s]/g, "").replace(/(ex|excl|excluding)\.?\s*gst$/i, ""))
  return Number.isFinite(n) && n >= 0 && n < 1e10 ? String(Math.round(n)) : null
}

/** The answer as the set-up keeps it, or null when it would not pass. */
export function cleanFormExtra(key: FormExtraKey, raw: string): string | null {
  const long = key === "invoice_notes"
  const v = long ? raw.replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim() : raw.trim().replace(/\s+/g, " ")
  if (!v || v.length > (long ? 1000 : 200)) return null
  switch (key) {
    case "acn": {
      const d = v.replace(/\s/g, "")
      return /^\d{9}$/.test(d) ? d : null
    }
    case "entity_type":
      return ENTITY_TYPES.find((t) => t.toLowerCase() === v.toLowerCase()) ?? null
    case "po_required":
      return /^y(es)?$/i.test(v) ? "Yes" : /^no?$/i.test(v) ? "No" : null
    case "signatory_email":
      return EMAIL.test(v) ? v.toLowerCase() : null
    case "years_trading": {
      const n = Number(v.replace(/\s*years?$/i, ""))
      return Number.isFinite(n) && n >= 0 && n <= 300 ? String(n) : null
    }
    case "spend_3_months":
    case "spend_12_months":
      return dollars(v)
    default:
      return v
  }
}

/**
 * The form's name, in sentence case. The only place it is set: the document title (last word in
 * serif), the file name, the button, the help text and the source label all come from it.
 */
export const FORM_NAME = "Client information form"
/** "Client Information Form", for the file name. */
export const FORM_NAME_TITLE = FORM_NAME.replace(/\b\w/g, (c) => c.toUpperCase())

/** How a suggestion read from a returned form names its source: "Client information form: <file>". */
export const FORM_SOURCE = `${FORM_NAME}: `

/** Saved answers from the set-up row's jsonb, keeping only known keys that still pass. */
export function parseFormAnswers(raw: unknown): FormAnswers {
  const out: FormAnswers = {}
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out
  for (const [k, v] of Object.entries(raw)) {
    if (isFormExtraKey(k) && typeof v === "string") {
      const c = cleanFormExtra(k, v)
      if (c) out[k] = c
    }
  }
  return out
}

