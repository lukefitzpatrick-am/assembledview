/**
 * CC4 (Q533 to Q537, Q576): fill the brand kit contract templates. Pure, no
 * server-only: the template bytes come in, the .docx bytes go out.
 *
 * Rules, as the assembled-create skill: only placeholders are filled, a
 * placeholder is a whole run, and anything not filled stays as [placeholder]
 * and is listed. No legal clause is written or changed, except the fee section
 * Q576 replaced: the three example paragraphs (10%, 15%, 20%) become one block
 * per channel row in the template's own wording.
 */
import JSZip from "jszip"

import { DOCUMENT_TITLE, type ContractDocument } from "./documents"

export type { ContractDocument } from "./documents"


/** One fee row (Q535): free entries per channel. Null or 0 = none. */
export type FeeRow = { channel: string; feePct: number | null; commissionPct: number | null }

export type ContractInput = {
  legalName: string
  tradingName: string
  abn: string
  address: string
  /** YYYY-MM-DD */
  startDate: string
  termYears: number
  noticeDays: number
  paymentDays: number | null
  feeRows: FeeRow[]
  /** YYYY-MM-DD, the letter's date */
  today: string
}

type Values = Record<string, string | string[]>

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const WORDS: Record<number, string> = { 7: "seven", 14: "fourteen", 15: "fifteen", 21: "twenty-one", 30: "thirty", 45: "forty-five", 60: "sixty", 90: "ninety" }

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const longDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
const pct = (n: number) => String(Math.round(n * 100) / 100)

/** The last day of a term that starts on `start`: the day before the same date `years` later. */
export function termEnd(start: string, years: number): string {
  const d = new Date(`${start}T00:00:00Z`)
  d.setUTCFullYear(d.getUTCFullYear() + years)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/** "thirty (30)" as the template writes it; a number with no word stays a number. */
export const daysInWords = (n: number) => (WORDS[n] ? `${WORDS[n]} (${n})` : String(n))

/** Gross divided by this is the Nett Cost to Client, as the template's clarity line: 15% gives 0.85, 10% gives 0.90. */
export function feeDivisor(feePct: number): string {
  const s = String(Math.round((1 - feePct / 100) * 10_000) / 10_000)
  const dec = s.split(".")[1] ?? ""
  return dec.length >= 2 ? s : `${s}${dec ? "" : "."}${"0".repeat(2 - dec.length)}`
}

/** What each placeholder becomes. Anything blank is left out, so it stays as [placeholder]. */
function contractValues(doc: ContractDocument, c: ContractInput): Values {
  const out: Values = {}
  const put = (k: string, v: string | string[] | null | undefined) => {
    if (Array.isArray(v) ? v.every((x) => x.trim()) : v?.trim()) out[k] = v!
  }
  if (doc === "agreement") {
    put("[Client legal name]", c.legalName)
    put("[T/A trading name]", c.tradingName ? `T/A ${c.tradingName}` : "")
    put("[Client ABN]", c.abn ? c.abn.replace(/^(\d{2})(\d{3})(\d{3})(\d{3})$/, "$1 $2 $3 $4") : "")
    put("[Client address]", c.address)
    put("[Client]", c.tradingName || c.legalName)
    put("[Media planning and media buying]", "Media planning and media buying")
    put("[Media Planning and Media Buying]", "Media Planning and Media Buying")
    put("[90]", String(c.noticeDays))
    put("[3]", String(c.termYears))
    put("[DD/MM/YYYY]", [dmy(c.startDate), dmy(termEnd(c.startDate, c.termYears))])
    if (c.paymentDays) put("[thirty (30)]", daysInWords(c.paymentDays))
  }
  if (doc === "appointment") {
    put("[Client Company Name]", c.legalName)
    put("[Day Month Year]", longDate(c.today))
    put("[Start Date]", longDate(c.startDate))
  }
  return out
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
const PARA = /<w:p[ >][\s\S]*?<\/w:p>/g
const paraText = (p: string) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => unesc(m[1])).join("")
const PLACEHOLDER_COLOUR = /<w:color w:val="246646"\/>/

/** Whole-run fill. A key with several values takes them in order; "[Client]" inside a longer run (the footer) too. */
function fillXml(xml: string, values: Values, used: Map<string, number>): string {
  const filled = xml.replace(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g, (run) => {
    const t = run.match(/<w:t([^>]*)>([^<]*)<\/w:t>/)
    if (!t) return run
    const key = unesc(t[2])
    const v = values[key]
    if (v === undefined) return run
    const n = used.get(key) ?? 0
    const value = Array.isArray(v) ? v[n] : v
    if (value === undefined) return run
    used.set(key, n + 1)
    return run.replace(PLACEHOLDER_COLOUR, "").replace(/<w:rPr><\/w:rPr>/, "").replace(t[0], () => `<w:t xml:space="preserve">${esc(value)}</w:t>`)
  })
  const client = values["[Client]"]
  return typeof client === "string" ? filled.replace(/\[Client\]/g, () => esc(client)) : filled
}

/** A copy of a one-run paragraph with new text (keeps its style and numbering). */
const withText = (tpl: string, text: string) => tpl.replace(/<w:t[^>]*>[^<]*<\/w:t>/, () => `<w:t xml:space="preserve">${esc(text)}</w:t>`)

/**
 * Q576: the scope list and the fee section from the fee rows. The scope list's two example
 * lines become one line per channel; the three example fee blocks become one block per row.
 * Returns the xml unchanged when there are no rows or the template is not the one expected.
 */
function replaceFeeSection(xml: string, rows: FeeRow[]): string {
  if (rows.length === 0) return xml
  const paras = xml.match(PARA) ?? []
  const texts = paras.map(paraText)
  const scope = texts.findIndex((t) => t.startsWith("[Paid Search"))
  const start = texts.indexOf("For the buying of Search and Social Media")
  const end = texts.findIndex((t) => t.startsWith("Activity falling outside of the media scope of work"))
  const subTpl = paras[texts.indexOf("The Agency will incorporate this fee within the final Nett Cost to Client.")]
  if (scope < 0 || !texts[scope + 1]?.startsWith("[Paid Social") || start < 0 || end <= start || !subTpl) return xml
  const clauseTpl = paras[start]
  const fees = rows.flatMap((r) => {
    const out = [withText(clauseTpl, `For the buying of ${r.channel}`)]
    if (r.feePct) {
      out.push(
        withText(subTpl, `The Agency will charge a service fee of ${pct(r.feePct)}%.`),
        withText(subTpl, "The Agency will incorporate this fee within the final Nett Cost to Client."),
        withText(subTpl, `For clarity, the calculation is “Gross cost of activity / ${feeDivisor(r.feePct)} = Nett Cost to Client”`),
      )
    }
    if (r.commissionPct) {
      out.push(withText(subTpl, `Where agency commission is paid by the media vendor, the Agency will retain agency commission of ${pct(r.commissionPct)}% as payment for the provision of Service.`))
    }
    if (!r.feePct && !r.commissionPct) out.push(withText(subTpl, "The Agency will not charge a service fee."))
    return out
  })
  const scopeLines = rows.map((r) => withText(subTpl, r.channel))
  // Replace from the end backwards so earlier positions stay right.
  const swaps: [string, string][] = [
    [paras.slice(start, end).join(""), fees.join("")],
    [paras[scope] + paras[scope + 1], scopeLines.join("")],
  ]
  return swaps.reduce((x, [from, to]) => {
    const at = x.indexOf(from)
    return at < 0 ? x : x.slice(0, at) + to + x.slice(at + from.length)
  }, xml)
}

const PARTS = /^word\/(document|header\d*|footer\d*)\.xml$/

/** The filled .docx and every [placeholder] still in it. */
export async function fillContract(template: Uint8Array, doc: ContractDocument, c: ContractInput): Promise<{ bytes: Uint8Array; leftUnfilled: string[] }> {
  const zip = await JSZip.loadAsync(template)
  const values = contractValues(doc, c)
  const used = new Map<string, number>()
  const left = new Set<string>()
  for (const name of Object.keys(zip.files).filter((n) => PARTS.test(n)).sort()) {
    let xml = await zip.file(name)!.async("string")
    if (doc === "agreement" && name === "word/document.xml") xml = replaceFeeSection(xml, c.feeRows)
    xml = fillXml(xml, values, used)
    for (const p of xml.match(PARA) ?? []) for (const m of paraText(p).matchAll(/\[[^\]]+\]/g)) left.add(m[0])
    zip.file(name, xml)
  }
  // A .dotx becomes a .docx by its main part's content type.
  const types = await zip.file("[Content_Types].xml")!.async("string")
  zip.file("[Content_Types].xml", types.replace("wordprocessingml.template.main+xml", "wordprocessingml.document.main+xml"))
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })
  return { bytes, leftUnfilled: [...left].sort() }
}

/** "Media Services Agreement - Client - draft v1 - 20261215.docx" (Q537 naming). */
export function contractFileName(doc: ContractDocument, client: string, version: number, today: string): string {
  const safe = client.replace(/[\\/:*?"<>|#%]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Client"
  return `${DOCUMENT_TITLE[doc]} - ${safe} - draft v${version} - ${today.replace(/-/g, "")}.docx`
}

/** "Media Services Agreement - Client - signed - 20261215.pdf" */
export function signedFileName(doc: ContractDocument, client: string, signedOn: string, original: string): string {
  const ext = original.toLowerCase().split(".").pop() ?? "pdf"
  return contractFileName(doc, client, 1, signedOn).replace(/ - draft v1 - /, " - signed - ").replace(/\.docx$/, `.${ext}`)
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
export const realDay = (s: string) => YMD.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "")
const pctOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v))

/** The Contract card's form, checked at the route. Blank text is allowed (it stays a placeholder); numbers must make sense. */
export function parseContractInput(raw: unknown): { input: Omit<ContractInput, "today"> } | { error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const startDate = str(r.startDate, 10)
  if (!realDay(startDate)) return { error: "Pick a start date." }
  const termYears = Number(r.termYears)
  const noticeDays = Number(r.noticeDays)
  const paymentDays = pctOrNull(r.paymentDays)
  if (!Number.isInteger(termYears) || termYears < 1 || termYears > 10) return { error: "Term is 1 to 10 years." }
  if (!Number.isInteger(noticeDays) || noticeDays < 1 || noticeDays > 365) return { error: "Notice is 1 to 365 days." }
  if (paymentDays !== null && (!Number.isInteger(paymentDays) || paymentDays < 1 || paymentDays > 180)) return { error: "Payment days is 1 to 180." }
  const rows = Array.isArray(r.feeRows) ? r.feeRows : []
  if (rows.length > 30) return { error: "Up to 30 fee rows." }
  const feeRows: FeeRow[] = []
  for (const row of rows) {
    const x = (row && typeof row === "object" ? row : {}) as Record<string, unknown>
    const channel = str(x.channel, 80)
    const feePct = pctOrNull(x.feePct)
    const commissionPct = pctOrNull(x.commissionPct)
    if (!channel) return { error: "Every fee row needs a channel name." }
    for (const v of [feePct, commissionPct]) if (v !== null && (!Number.isFinite(v) || v < 0 || v >= 100)) return { error: `${channel}: percentages are 0 to 99.99.` }
    feeRows.push({ channel, feePct, commissionPct })
  }
  return {
    input: {
      legalName: str(r.legalName),
      tradingName: str(r.tradingName),
      abn: str(r.abn).replace(/\s/g, ""),
      address: str(r.address),
      startDate,
      termYears,
      noticeDays,
      paymentDays,
      feeRows,
    },
  }
}
