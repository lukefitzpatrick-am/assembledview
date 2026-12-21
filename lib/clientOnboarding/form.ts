/**
 * Client onboarding form (Luke 21 Dec, Q890 to Q897). Pure, no server-only: the
 * brand kit letterhead comes in, a Word form goes out; a returned form comes in,
 * its answers come out. AV never sends it (Q537): a person downloads it and sends it.
 *
 * Each answer box is a Word content control tagged "avform:<key>", so a returned
 * .docx is read exactly, without AVA. Keys that are client columns become the same
 * ticked suggestions as CC3; the rest are kept on the client's set-up (SQL 0190).
 * Fees and commercial terms are not on the form: the agreement holds them.
 */
import JSZip from "jszip"

import { cleanDetail, isDetailKey, type DetailKey, type Suggestion } from "./details"
import { cleanFormExtra, ENTITY_TYPES, FORM_SOURCE, isFormExtraKey, type FormAnswers, type FormExtraKey } from "./formFields"

type FieldKey = DetailKey | FormExtraKey
type Field = { key: FieldKey; label: string; choices?: readonly string[]; long?: boolean }
type Section = { title: string; note?: string; fields: Field[] }

export const FORM_SECTIONS: Section[] = [
  {
    title: "Your business.",
    note: "Exactly as it should appear on the agreement and on invoices.",
    fields: [
      { key: "legalbusinessname", label: "Legal entity name" },
      { key: "trading_name", label: "Trading name, if different" },
      { key: "abn", label: "ABN" },
      { key: "acn", label: "ACN, if a company" },
      { key: "entity_type", label: "Type of entity", choices: ENTITY_TYPES },
      { key: "streetaddress", label: "Registered street address" },
      { key: "suburb", label: "Suburb" },
      { key: "state_dropdown", label: "State" },
      { key: "postcode", label: "Postcode" },
      { key: "website", label: "Website" },
    ],
  },
  {
    title: "Who signs the agreement.",
    note: "A director or other officer who can sign for the business above.",
    fields: [
      { key: "signatory_name", label: "Full name" },
      { key: "signatory_title", label: "Position" },
      { key: "signatory_email", label: "Email" },
    ],
  },
  {
    title: "Main contact.",
    note: "The person we work with day to day.",
    fields: [
      { key: "keyfirstname", label: "First name" },
      { key: "keylastname", label: "Last name" },
      { key: "keyemail", label: "Email" },
      { key: "keyphone", label: "Phone" },
    ],
  },
  {
    title: "Accounts and invoices.",
    note: "Who receives our invoices and pays them.",
    fields: [
      { key: "billingfirstname", label: "First name" },
      { key: "billinglastname", label: "Last name" },
      { key: "billingemail", label: "Email for invoices" },
      { key: "billingphone", label: "Phone" },
      { key: "po_required", label: "Do invoices need a purchase order number?", choices: ["Yes", "No"] },
      { key: "invoice_notes", label: "Anything else your accounts team needs on an invoice", long: true },
    ],
  },
  {
    title: "Credit insurance.",
    note: "We insure what clients owe us for media booked on their behalf. Our insurer asks for these. Amounts in dollars, excluding GST.",
    fields: [
      { key: "directors", label: "Directors' full names", long: true },
      { key: "years_trading", label: "Years trading" },
      { key: "spend_3_months", label: "Expected media spend, first 3 months" },
      { key: "spend_12_months", label: "Expected media spend, first 12 months" },
    ],
  },
]

const XML_ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
// Control characters are not allowed in Word's XML; a stray one in a client column would break the file.
const esc = (s: string) => s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-f]+);/gi, (m, n: string, d: string, h: string) => (n ? XML_ENT[n.toLowerCase()] : String.fromCodePoint(d ? Number(d) : parseInt(h, 16))))

const LINE = "E4DED2"
const SAND = "EFE9DF"
const MUTED = "6B6A5E"
const TEXT_WIDTH = 9638 // A4 less the letterhead's 1134 margins
const LABEL_WIDTH = 3700

const run = (text: string, rPr = "") => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`
const para = (inner: string, pPr = "") => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${inner}</w:p>`
const styled = (style: string, inner: string) => para(inner, `<w:pStyle w:val="${style}"/>`)

/** One answer box: a content control holding the known value, or Word's grey prompt when empty. */
function answerBox(f: Field, value: string, id: number): string {
  const empty = !value
  const kind = f.choices
    ? `<w:dropDownList>${f.choices.map((c) => `<w:listItem w:displayText="${esc(c)}" w:value="${esc(c)}"/>`).join("")}</w:dropDownList>`
    : `<w:text${f.long ? ' w:multiLine="1"' : ""}/>`
  const shown = empty ? (f.choices ? "Choose one" : "Type here") : value
  const lines = shown.split("\n")
  const runs = lines.map((l, i) => (i ? `<w:r><w:br/></w:r>` : "") + run(l, empty ? `<w:color w:val="${MUTED}"/>` : "")).join("")
  return (
    `<w:sdt><w:sdtPr><w:alias w:val="${esc(f.label)}"/><w:tag w:val="avform:${f.key}"/><w:id w:val="${id}"/>${empty ? "<w:showingPlcHdr/>" : ""}${kind}</w:sdtPr>` +
    `<w:sdtContent>${para(runs, '<w:spacing w:before="40" w:after="40"/>')}</w:sdtContent></w:sdt>`
  )
}

const cell = (width: number, inner: string, fill?: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="4" w:color="${LINE}"/><w:right w:val="nil"/></w:tcBorders>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ""}<w:vAlign w:val="center"/></w:tcPr>${inner}</w:tc>`

function sectionXml(s: Section, values: Record<string, string>, nextId: () => number): string {
  const rows = s.fields
    .map((f) => `<w:tr>${cell(LABEL_WIDTH, para(run(f.label, "<w:b/><w:bCs/>"), '<w:spacing w:before="40" w:after="40"/>'))}${cell(TEXT_WIDTH - LABEL_WIDTH, answerBox(f, values[f.key] ?? "", nextId()), SAND)}</w:tr>`)
    .join("")
  const table =
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid><w:gridCol w:w="${LABEL_WIDTH}"/><w:gridCol w:w="${TEXT_WIDTH - LABEL_WIDTH}"/></w:tblGrid>${rows}</w:tbl>`
  return styled("Heading2", run(s.title)) + (s.note ? para(run(s.note, `<w:color w:val="${MUTED}"/>`)) : "") + table
}

export type FormInput = {
  /** The client name the form is prepared for. */
  clientName: string
  /** What AV already holds, by field key: client columns and saved answers. */
  values: Record<string, string>
  /** Who the client returns it to, when the set-up names a lead. */
  returnTo: string | null
  /** e.g. "21 December 2026" */
  dateText: string
}

/** The form's body XML (the letterhead keeps its header, footer and page set-up). */
function formBodyXml(f: FormInput): string {
  let id = 9001
  const back = f.returnTo ? `Send the completed file back to ${f.returnTo}.` : "Send the completed file back to your Assembled Media contact."
  return [
    styled("Title", run("Client onboarding ") + run("form.", '<w:rStyle w:val="SerifItalic"/>')),
    styled("Lead", run(`Prepared for ${f.clientName || "our new client"} · ${f.dateText}`)),
    para(run("Thank you for choosing Assembled Media. We need these details for your agreement, your invoices and our credit insurance. We have filled in what we already know: please check it, complete the rest and correct anything that is wrong.")),
    para(run(`Type into the shaded boxes and keep it as a Word file, so the answers come straight into our system. ${back}`)),
    ...FORM_SECTIONS.map((s) => sectionXml(s, f.values, () => id++)),
    para(run("Fees and commercial terms are agreed in your agreement, not here. We keep these details only to work with you, as our privacy policy describes.", `<w:color w:val="${MUTED}"/><w:sz w:val="16"/>`), '<w:spacing w:before="240"/>'),
  ].join("")
}

/** The Word form from the brand kit letterhead (.dotx bytes in, .docx bytes out). */
export async function buildFormDocx(letterhead: Uint8Array, f: FormInput): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(letterhead)
  const xml = await zip.file("word/document.xml")!.async("string")
  const start = xml.indexOf("<w:body>") + "<w:body>".length
  const sect = xml.lastIndexOf("<w:sectPr")
  if (start < "<w:body>".length || sect < start) throw new Error("The letterhead template has no body to replace.")
  zip.file("word/document.xml", xml.slice(0, start) + formBodyXml(f) + xml.slice(sect))
  const types = await zip.file("[Content_Types].xml")!.async("string")
  zip.file("[Content_Types].xml", types.replace("wordprocessingml.template.main+xml", "wordprocessingml.document.main+xml"))
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })
}

/** Every answered avform box in a document part, as typed. Null when the part has no avform box (not our form). */
export function readFormXml(xml: string): Record<FieldKey, string> | null {
  const out = {} as Record<FieldKey, string>
  let found = false
  // Found by tag, not by a <w:sdt> match, so a box Word wrapped in another control still reads only its own content.
  for (const m of xml.matchAll(/<w:tag w:val="avform:([a-z0-9_]+)"\s*\/>/g)) {
    const tag = m[1]
    if (!(isDetailKey(tag) || isFormExtraKey(tag))) continue
    found = true
    const at = m.index ?? 0
    const prStart = xml.lastIndexOf("<w:sdtPr", at)
    const prEnd = xml.indexOf("</w:sdtPr>", at)
    const open = xml.indexOf("<w:sdtContent>", at)
    const close = xml.indexOf("</w:sdtContent>", open)
    if (prStart < 0 || prEnd < 0 || open < 0 || close < 0) continue
    if (/<w:showingPlcHdr\s*\/>/.test(xml.slice(prStart, prEnd))) continue
    const text = unesc(
      xml
        .slice(open, close)
        // Tracked changes: deleted and moved-away text is not the answer; nor are field codes.
        .replace(/<w:(del|moveFrom)\b[^>]*>[\s\S]*?<\/w:\1>/g, "")
        .replace(/<w:(delText|instrText)\b[^>]*>[\s\S]*?<\/w:\1>/g, "")
        .replace(/<w:(br|cr)\b[^>]*\/>/g, "\n")
        .replace(/<w:tab\b[^>]*\/>/g, " ")
        .replace(/<\/w:p>/g, "\n")
        .replace(/<[^>]+>/g, ""),
    )
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join("\n")
    if (text && !out[tag]) out[tag] = text
  }
  return found ? out : null
}

/** A returned .docx: null when it is not our form (AVA reads it instead). */
export async function readFormDocx(bytes: Uint8Array): Promise<Record<FieldKey, string> | null> {
  try {
    const xml = await (await JSZip.loadAsync(bytes)).file("word/document.xml")?.async("string")
    return xml ? readFormXml(xml) : null
  } catch {
    return null
  }
}

export type FormRead = { suggestions: Suggestion[]; answers: FormAnswers; rejected: string[] }

/**
 * The form's answers split as the Onboarding tab saves them: client columns as
 * suggestions marked with the file name, the rest as set-up answers. Anything that
 * fails its check is named in rejected so a person types it by hand.
 */
export function formSuggestions(read: Record<string, string>, fileName: string): FormRead {
  const suggestions: Suggestion[] = []
  const answers: FormAnswers = {}
  const rejected: string[] = []
  for (const [key, raw] of Object.entries(read)) {
    if (isDetailKey(key)) {
      const value = cleanDetail(key, raw)
      if (value) suggestions.push({ field: key, value, source: FORM_SOURCE + fileName })
      else rejected.push(key)
    } else if (isFormExtraKey(key)) {
      const value = cleanFormExtra(key, raw)
      if (value) answers[key] = value
      else rejected.push(key)
    }
  }
  return { suggestions, answers, rejected }
}

/** "Client Onboarding Form - Client - 20261221.docx" */
export function formFileName(client: string, today: string): string {
  const safe = client.replace(/[\\/:*?"<>|#%]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Client"
  return `Client Onboarding Form - ${safe} - ${today.replace(/-/g, "")}.docx`
}
