/**
 * CC4 (Q533 to Q537, Q576) and CC4b (Luke 16 Dec): fill the brand kit contract
 * templates. Pure, no server-only: the template bytes come in, the .docx bytes go out.
 *
 * Rules, as the assembled-create skill: placeholders are filled as whole runs, and
 * anything not filled stays as [placeholder] and is listed. Schedule 1 is rebuilt
 * from the card's choices only where Luke asked: the scope lists (services in and
 * out of scope), the fee section (fee rows from the channel mix, a retainer and its
 * PRIP in the wording of our signed Hartmann agreement, other agreed terms), the
 * rollover line, and the audit clause in the agreement body. No other clause changes.
 */
import JSZip from "jszip"

import { DOCUMENT_TITLE, type ContractDocument } from "./documents"
import { DEFAULT_IN_SCOPE, isServiceKey, listWords, mergeFeeRows, money, SERVICES, type FeeRow, type RetainerTerms, type ServiceKey } from "./options"

export type { ContractDocument } from "./documents"
export type { FeeRow, RetainerTerms } from "./options"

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
  /** false = no fees at all (retainer only). */
  feesOn: boolean
  feeRows: FeeRow[]
  retainer: RetainerTerms | null
  auditRights: boolean
  rollover: boolean
  rolloverDays: number
  /** Services ticked into the core scope of work; the rest are listed as outside it. */
  inScope: ServiceKey[]
  /** Free lines added to the fee section as "Other agreed terms". */
  otherTerms: string[]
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

/**
 * A copy of a template paragraph with new text: its paragraph style and numbering, and its first
 * run's formatting without the placeholder colour, as one run. Works for one-run and many-run paragraphs.
 */
const withText = (tpl: string, text: string) => {
  const open = tpl.match(/^<w:p(?:\s[^>]*)?>/)?.[0] ?? "<w:p>"
  const pPr = tpl.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? ""
  const rPr = (tpl.match(/<w:r(?:\s[^>]*)?>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/)?.[1] ?? "").replace(PLACEHOLDER_COLOUR, "").replace(/<w:rPr><\/w:rPr>/, "")
  return `${open}${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`
}

type Block = string[]

/** Swap each [from, to] once, last first, so earlier positions stay right. A `from` that is missing is skipped. */
const swapAll = (xml: string, swaps: [string, string][]) =>
  swaps.reduce((x, [from, to]) => {
    const at = from ? x.indexOf(from) : -1
    return at < 0 ? x : x.slice(0, at) + to + x.slice(at + from.length)
  }, xml)

/** The retainer, and its PRIP when part of it is held at risk: the wording of our signed Hartmann agreement (Schedule 1, 4.1 and 4.2). */
export function retainerLines(r: RetainerTerms): { clause: string; subs: string[] }[] {
  const out = [{ clause: "Retainer fee", subs: [`Monthly Payable Fee: ${money(r.monthlyFee)} + GST.`] }]
  const risk = r.atRiskPct ?? 0
  if (risk <= 0) return out
  const held = Math.round(r.monthlyFee * risk) / 100
  out[0].subs.push(
    `${pct(risk)}% of this fee is conserved fee at risk. Therefore, the Monthly Payable Fee is ${money(r.monthlyFee - held)} + GST until the Performance Related Incentive Payment can be evaluated. The details of this evaluation are outlined below.`,
  )
  const nps = Math.min(100, Math.max(0, r.npsSharePct))
  const factors: string[] = []
  if (nps > 0) factors.push(`Client satisfaction: ${pct(nps)}% payable based on the Agency receiving a ${pct(r.npsMin)} or above within the NPS survey results for overall client satisfaction.`)
  if (nps < 100) factors.push(`Business objective: ${pct(100 - nps)}% payable based on the Agency delivering the Client business objectives as agreed during the briefing session prior to the campaign launching.`)
  const subs = [
    `The Agency will be entitled to a performance-related incentive payment, amounting to ${pct(risk)}% of the Monthly Payable Fee. This incentive is determined by ${factors.length === 2 ? "two main factors" : "the following"}:`,
    ...factors,
  ]
  if (nps < 100) subs.push("Where there are multiple objectives set for the Business PRIP, each objective will represent an even distribution of the Business PRIP.")
  subs.push(
    "Each PRIP requirement will be evaluated separately. The Agency shall be entitled to receive the portion of the PRIP corresponding to the criteria it has met, even if it does not meet all criteria.",
    "This will be evaluated quarterly, in the month following the end of the quarter. For example, the January to March quarter will be evaluated and processed in April.",
  )
  if (nps < 100) subs.push("The Client, at its discretion, may update the Business objectives pertaining to the Business PRIP from time to time and confirm this with the Agency in writing. These updates will not require an amendment to this Agreement.")
  subs.push(`For added clarity, the total incentive is ${money(held)} + GST per month, or ${money(held * 3)} + GST per quarter.`)
  out.push({ clause: "Performance related incentive payment (PRIP)", subs })
  if (nps < 100 && r.kpis.length) out.push({ clause: "The PRIP payment is contingent upon meeting the below business key performance indicators:", subs: r.kpis })
  return out
}

/**
 * Schedule 1 and the audit clause from the card's choices (Q576, CC4b). Each part is found by the
 * template's own words and left alone when the template is not the one expected.
 */
function rebuildSchedule(xml: string, c: ContractInput): string {
  const paras = xml.match(PARA) ?? []
  const texts = paras.map(paraText)
  const at = (start: string) => texts.findIndex((t) => t.startsWith(start))
  const subTpl = paras[texts.indexOf("The Agency will incorporate this fee within the final Nett Cost to Client.")]
  const swaps: [string, string][] = []

  // Services in and out of scope. The core list is the two [Paid ...] lines; the outside list runs a to o.
  const scope = at("[Paid Search")
  const outIntro = at("The Agency may also provide Services")
  const outFirst = at("Direct and Programmatic Buying")
  const outLast = at("Other related services")
  if (scope >= 0 && texts[scope + 1]?.startsWith("[Paid Social") && outIntro > scope && outFirst === outIntro + 1 && outLast >= outFirst) {
    const inScope = new Set(c.inScope)
    const coreTpl = paras[scope]
    const outTpl = paras[outFirst + 1] ?? paras[outFirst]
    const core = SERVICES.filter((x) => inScope.has(x.key)).map((x) => withText(coreTpl, x.label))
    const outside = SERVICES.filter((x) => !inScope.has(x.key)).map((x) => withText(outTpl, x.label))
    swaps.push(
      [paras.slice(outIntro, outLast + 1).join(""), outside.length ? paras[outIntro] + outside.join("") : ""],
      [paras[scope] + paras[scope + 1], core.join("")],
    )
  }

  // Rollover: kept with its notice days, or taken out.
  const roll = at("Rollover:")
  if (roll >= 0) {
    const text = `Rollover: the contract will be deemed to rollover if notice in writing is not received ${c.rolloverDays} days prior to termination date of contract.`
    swaps.push([paras[roll], c.rollover ? withText(paras[roll], text) : ""])
  }

  // The fee section: retainer (and PRIP), fee rows, other agreed terms. Untouched when there is nothing to put in.
  const start = texts.indexOf("For the buying of Search and Social Media")
  const end = at("Activity falling outside of the media scope of work")
  const blocks = c.feesOn ? mergeFeeRows(c.feeRows) : []
  const terms = c.otherTerms.filter((t) => t.trim())
  if (start >= 0 && end > start && subTpl && (blocks.length || c.retainer || terms.length || !c.feesOn)) {
    const clauseTpl = paras[start]
    const clause = (title: string, subs: string[]): Block => [withText(clauseTpl, title), ...subs.map((x) => withText(subTpl, x))]
    const parts: Block[] = []
    if (c.retainer) for (const r of retainerLines(c.retainer)) parts.push(clause(r.clause, r.subs))
    for (const b of blocks) {
      const subs: string[] = []
      if (b.feePct) {
        subs.push(
          `The Agency will charge a service fee of ${pct(b.feePct)}%.`,
          "The Agency will incorporate this fee within the final Nett Cost to Client.",
          `For clarity, the calculation is “Gross cost of activity / ${feeDivisor(b.feePct)} = Nett Cost to Client”`,
        )
      }
      if (b.commissionPct) subs.push(`Where agency commission is paid by the media vendor, the Agency will retain agency commission of ${pct(b.commissionPct)}% as payment for the provision of Service.`)
      parts.push(clause(`For the buying of ${listWords(b.channels)}`, subs))
    }
    if (!c.feesOn) parts.push(clause("Media fees", ["The Agency will not charge a service fee or retain agency commission on media bought under this Agreement."]))
    if (terms.length) parts.push(clause("Other agreed terms", terms))
    swaps.push([paras.slice(start, end).join(""), parts.flat().join("")])
  }

  // Audit rights (agreement body): the clause goes and its heading becomes "Responsibility".
  if (!c.auditRights) {
    const head = texts.indexOf("Responsibility and Audit")
    const audit = at("The Agency agrees to maintain accurate and up-to-date records")
    if (head >= 0 && audit > head) swaps.push([paras[audit], ""], [paras[head], withText(paras[head], "Responsibility")])
  }

  // Later parts first, so earlier positions stay right.
  return swapAll(xml, swaps.sort(([a], [b]) => xml.indexOf(b) - xml.indexOf(a)))
}

/** Older drafts' saved inputs lack the CC4b choices: these are the template's own. */
export const CONTRACT_OPTION_DEFAULTS = {
  feesOn: true,
  retainer: null,
  auditRights: true,
  rollover: true,
  rolloverDays: 90,
  inScope: DEFAULT_IN_SCOPE,
  otherTerms: [],
} satisfies Partial<ContractInput>

const PARTS = /^word\/(document|header\d*|footer\d*)\.xml$/

/** The filled .docx and every [placeholder] still in it. */
export async function fillContract(template: Uint8Array, doc: ContractDocument, c: ContractInput): Promise<{ bytes: Uint8Array; leftUnfilled: string[] }> {
  const zip = await JSZip.loadAsync(template)
  const values = contractValues(doc, c)
  const used = new Map<string, number>()
  const left = new Set<string>()
  for (const name of Object.keys(zip.files).filter((n) => PARTS.test(n)).sort()) {
    let xml = await zip.file(name)!.async("string")
    if (doc === "agreement" && name === "word/document.xml") xml = rebuildSchedule(xml, c)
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
const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100)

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
  if (rows.length > 40) return { error: "Up to 40 fee rows." }
  const feeRows: FeeRow[] = []
  for (const row of rows) {
    const x = (row && typeof row === "object" ? row : {}) as Record<string, unknown>
    const channel = str(x.channel, 80)
    const feePct = pctOrNull(x.feePct)
    const commissionPct = pctOrNull(x.commissionPct)
    if (!channel) return { error: "Every fee row needs a channel name." }
    for (const v of [feePct, commissionPct]) if (v !== null && (!Number.isFinite(v) || v < 0 || v >= 100)) return { error: `${channel}: percentages are 0 to 99.99.` }
    feeRows.push({ channel, feePct: r2(feePct), commissionPct: r2(commissionPct) })
  }
  const feesOn = r.feesOn !== false
  let retainer: RetainerTerms | null = null
  if (r.retainer && typeof r.retainer === "object") {
    const x = r.retainer as Record<string, unknown>
    const monthlyFee = Number(x.monthlyFee)
    const atRiskPct = pctOrNull(x.atRiskPct)
    const npsSharePct = x.npsSharePct === undefined || x.npsSharePct === "" ? 50 : Number(x.npsSharePct)
    const npsMin = x.npsMin === undefined || x.npsMin === "" ? 7 : Number(x.npsMin)
    if (!Number.isFinite(monthlyFee) || monthlyFee <= 0 || monthlyFee > 10_000_000) return { error: "Give the retainer's monthly fee in dollars, ex GST." }
    if (atRiskPct !== null && (!Number.isFinite(atRiskPct) || atRiskPct < 0 || atRiskPct > 50)) return { error: "The amount at risk is 0 to 50% of the fee." }
    if (!Number.isFinite(npsSharePct) || npsSharePct < 0 || npsSharePct > 100) return { error: "The client satisfaction share is 0 to 100%." }
    if (!Number.isFinite(npsMin) || npsMin < 0 || npsMin > 10) return { error: "The NPS score is 0 to 10." }
    const kpis = (Array.isArray(x.kpis) ? x.kpis : []).map((k) => str(k, 200)).filter(Boolean).slice(0, 12)
    retainer = { monthlyFee: Math.round(monthlyFee * 100) / 100, atRiskPct: r2(atRiskPct), npsSharePct: r2(npsSharePct)!, npsMin, kpis }
  }
  if (!feesOn && !retainer) return { error: "With no fees, add a retainer: the agreement needs one or the other." }
  // With a retainer, fees on but no rate would leave the agreement silent on media fees.
  if (feesOn && retainer && !feeRows.some((f) => f.feePct || f.commissionPct)) return { error: "Give at least one fee or commission rate, or untick fees." }
  const rolloverDays = r.rolloverDays === undefined || r.rolloverDays === "" ? 90 : Number(r.rolloverDays)
  if (r.rollover !== false && (!Number.isInteger(rolloverDays) || rolloverDays < 1 || rolloverDays > 365)) return { error: "Rollover notice is 1 to 365 days." }
  const inScope = Array.isArray(r.inScope) ? [...new Set(r.inScope.filter(isServiceKey))] : DEFAULT_IN_SCOPE
  if (inScope.length === 0) return { error: "Tick at least one service in scope." }
  const otherTerms = (Array.isArray(r.otherTerms) ? r.otherTerms : []).map((t) => str(t, 1000)).filter(Boolean).slice(0, 10)
  return {
    input: {
      feesOn,
      retainer,
      auditRights: r.auditRights !== false,
      rollover: r.rollover !== false,
      rolloverDays: r.rollover !== false ? rolloverDays : 90,
      inScope,
      otherTerms,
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
