import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import JSZip from "jszip"

import { commercialTermsOf, CONTRACT_OPTION_DEFAULTS, contractFileName, daysInWords, feeDivisor, fillContract, retainerLines, signedFileName, termEnd, type ContractInput } from "../fill"
import { agreementSummary, CHANNEL_MIX, mergeFeeRows, money, scopeOf, serviceOfChannel } from "../options"

const ASSETS = "lib/clientOnboarding/contracts/assets"
const input: ContractInput = {
  legalName: "Krusty Krab Pty Ltd",
  tradingName: "Krusty Krab",
  abn: "51824753556",
  address: "1 Bikini Bottom Rd, Sydney NSW 2000",
  startDate: "2027-01-04",
  termYears: 3,
  noticeDays: 90,
  paymentDays: 30,
  ...CONTRACT_OPTION_DEFAULTS,
  feeRows: [
    { channel: "Search", key: "search", feePct: 15, commission: false },
    { channel: "Television", key: "television", feePct: null, commission: true },
    { channel: "Prog Display", key: "progDisplay", feePct: 12.5, commission: false },
  ],
  today: "2026-12-15",
}

async function text(bytes: Uint8Array, part = "word/document.xml") {
  const zip = await JSZip.loadAsync(bytes)
  const xml = await zip.file(part)!.async("string")
  return { xml, types: await zip.file("[Content_Types].xml")!.async("string") }
}

test("small helpers", () => {
  assert.equal(termEnd("2027-01-04", 3), "2030-01-03")
  assert.equal(termEnd("2028-02-29", 1), "2029-02-28")
  assert.equal(daysInWords(30), "thirty (30)")
  assert.equal(daysInWords(28), "28")
  assert.equal(feeDivisor(15), "0.85")
  assert.equal(feeDivisor(10), "0.90")
  assert.equal(feeDivisor(20), "0.80")
  assert.equal(feeDivisor(12.5), "0.875")
  assert.equal(contractFileName("agreement", "Krusty/Krab", 2, "2026-12-15"), "Media Services Agreement - Krusty Krab - draft v2 - 20261215.docx")
  assert.equal(signedFileName("agreement", "Krusty Krab", "2027-01-05", "scan.PDF"), "Media Services Agreement - Krusty Krab - signed - 20270105.pdf")
})

test("the agreement: every placeholder filled, fee section per channel, a docx", async () => {
  const out = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Services-Agreement.dotx`), "agreement", input)
  assert.deepEqual(out.leftUnfilled, [])
  const { xml, types } = await text(out.bytes)
  assert.match(types, /wordprocessingml\.document\.main\+xml/)
  assert.doesNotMatch(types, /template\.main/)
  for (const s of [
    "Krusty Krab Pty Ltd",
    "T/A Krusty Krab",
    "51 824 753 556",
    "Commences: </w:t>",
    "04/01/2027",
    "03/01/2030",
    "thirty (30)",
    "For the buying of Television",
    "the Agency will retain that agency commission as payment for the provision of Service.",
    "The Agency will charge an activation fee of 12.5%.",
    "Gross cost of activity / 0.875 = Nett Cost to Client",
  ]) assert.ok(xml.includes(s), s)
  // The three example blocks are gone; the outside-scope block stays.
  assert.ok(!xml.includes("For the buying of Search and Social Media"))
  assert.ok(!xml.includes("non-commission bearing"))
  assert.ok(xml.includes("Activity falling outside of the media scope of work"))
  assert.ok(!xml.includes('w:val="246646"/></w:rPr><w:t xml:space="preserve">Krusty'))
  const footer = (await text(out.bytes, "word/footer1.xml")).xml
  assert.ok(footer.includes("Assembled Media Pty Ltd and Krusty Krab"))
})

test("blank values stay as placeholders and are listed; no fee rows leaves the examples", async () => {
  const out = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Services-Agreement.dotx`), "agreement", { ...input, abn: "", feeRows: [], paymentDays: null })
  assert.deepEqual(out.leftUnfilled, ["[0.80]", "[0.85]", "[0.9]", "[10]", "[15]", "[20]", "[Client ABN]", "[thirty (30)]"])
})

test("letter of appointment and terms", async () => {
  const loa = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Letter-of-Appointment.dotx`), "appointment", input)
  assert.deepEqual(loa.leftUnfilled, [])
  const { xml } = await text(loa.bytes)
  assert.ok(xml.includes("15 December 2026") && xml.includes("4 January 2027") && xml.includes("Krusty Krab Pty Ltd"))
  const terms = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Terms-and-Conditions.dotx`), "terms", input)
  assert.deepEqual(terms.leftUnfilled, [])
})

test("the form is checked at the route", async () => {
  const { parseContractInput } = await import("../fill")
  const ok = parseContractInput({ startDate: "2027-01-04", termYears: 3, noticeDays: 90, paymentDays: "", legalName: " A  B ", feeRows: [{ channel: "Search", key: "search", feePct: "15" }] })
  assert.deepEqual(ok, {
    input: { ...CONTRACT_OPTION_DEFAULTS, legalName: "A B", tradingName: "", abn: "", address: "", startDate: "2027-01-04", termYears: 3, noticeDays: 90, paymentDays: null, inScope: ["search"], feeRows: [{ channel: "Search", key: "search", feePct: 15, commission: false }] },
  })
  assert.deepEqual(parseContractInput({ startDate: "2027-02-30", termYears: 3, noticeDays: 90 }), { error: "Pick a start date." })
  assert.deepEqual(parseContractInput({ startDate: "2027-01-04", termYears: 3, noticeDays: 90, feeRows: [{ channel: "Search", feePct: 120 }] }), { error: "Search: the activation fee is 0 to 99.99%." })
  assert.deepEqual(parseContractInput({ startDate: "2027-01-04", termYears: 3, noticeDays: 90, feeRows: [{ channel: "", feePct: 1 }] }), { error: "Every media row needs a channel name." })
  const base = { startDate: "2027-01-04", termYears: 3, noticeDays: 90 }
  assert.deepEqual(parseContractInput({ ...base, feesOn: false, services: ["l"] }), { error: "Retainer only needs the retainer's monthly fee." })
  assert.deepEqual(parseContractInput({ ...base, pricing: "fixed_cost", services: ["zz"] }), { error: "Tick at least one channel or service in scope." })
  assert.deepEqual(parseContractInput({ ...base, retainer: { monthlyFee: "15100", atRiskPct: "60" } }), { error: "The amount at risk is 0 to 50% of the fee." })
  const r = parseContractInput({ ...base, pricing: "retainer_only", retainer: { monthlyFee: "15100", atRiskPct: "10", kpis: [" Page views ", ""] }, auditRights: false, feeRows: [{ channel: "Television", key: "television" }], services: ["p", "p", "b"] })
  assert.ok("input" in r)
  if ("input" in r) {
    assert.deepEqual(r.input.retainer, { monthlyFee: 15100, atRiskPct: 10, npsSharePct: 50, npsMin: 7, kpis: ["Page views"] })
    assert.deepEqual(r.input.inScope, ["b", "p"])
    assert.equal(r.input.pricing, "retainer_only")
    assert.equal(r.input.auditRights, false)
  }
  assert.deepEqual(parseContractInput({ ...base, retainer: { monthlyFee: 100 }, feeRows: [{ channel: "Search" }] }), { error: "Give at least one activation fee or tick commission retained, or pick another deal type." })
  const fixed = parseContractInput({ ...base, pricing: "fixed_cost", feeRows: [{ channel: "Search", key: "search" }, { channel: "Podcasts" }] })
  assert.ok("input" in fixed && fixed.input.pricing === "fixed_cost" && fixed.input.inScope.join() === "search,h")
  const commission = parseContractInput({ ...base, feeRows: [{ channel: "Radio", key: "radio", commission: true }] })
  assert.ok("input" in commission && commission.input.feeRows[0].commission === true)
  const odd = parseContractInput({ ...base, rollover: false, rolloverDays: "abc", feeRows: [{ channel: "Search", feePct: "12.345" }] })
  assert.ok("input" in odd && odd.input.feeRows[0].feePct === 12.35 && odd.input.rolloverDays === 90)
})

test("typed text with $ patterns and XML characters keeps every part well formed", async () => {
  const odd = { ...input, legalName: `A & B <Pty> "Ltd"`, tradingName: "Cash $' Co", address: "1 Rd $& more", feeRows: [{ channel: "Search & Social $`", feePct: 15, commission: false }] }
  const out = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Services-Agreement.dotx`), "agreement", odd)
  assert.deepEqual(out.leftUnfilled, [])
  const zip = await JSZip.loadAsync(out.bytes)
  for (const part of ["word/document.xml", "word/footer1.xml"]) {
    const xml = await zip.file(part)!.async("string")
    // Every tag closes: a $-pattern replacement would splice raw XML in and leave a w:t open.
    assert.equal((xml.match(/<w:t[ >]/g) ?? []).length, (xml.match(/<\/w:t>/g) ?? []).length, part)
    assert.ok(!xml.includes("$&") || xml.includes("1 Rd $&amp; more"), part)
  }
  const doc = await zip.file("word/document.xml")!.async("string")
  for (const s of ["A &amp; B &lt;Pty&gt; &quot;Ltd&quot;", "T/A Cash $' Co", "1 Rd $&amp; more", "For the buying of Search &amp; Social $`"]) assert.ok(doc.includes(s), s)
})

test("same rates share one clause; money; the PRIP in the Hartmann wording", () => {
  assert.deepEqual(mergeFeeRows([
    { channel: "Television", feePct: null, commission: true },
    { channel: "Radio", feePct: null, commission: true },
    { channel: "Search", feePct: 15, commission: false },
    { channel: "Cinema", feePct: null, commission: false },
  ]), [
    { channels: ["Television", "Radio"], feePct: null, commission: true },
    { channels: ["Search"], feePct: 15, commission: false },
  ])
  assert.equal(money(15100), "$15,100")
  assert.equal(money(1510.5), "$1,510.50")
  const lines = retainerLines({ monthlyFee: 15100, atRiskPct: 10, npsSharePct: 50, npsMin: 7, kpis: ["Samples 563 per month"] })
  assert.deepEqual(lines.map((l) => l.clause), ["Retainer fee", "Performance related incentive payment (PRIP)", "The PRIP payment is contingent upon meeting the below business key performance indicators:"])
  assert.ok(lines[0].subs[1].includes("the Monthly Payable Fee is $13,590 + GST"))
  assert.ok(lines[1].subs.at(-1)!.includes("$1,510 + GST per month, or $4,530 + GST per quarter"))
  assert.deepEqual(retainerLines({ monthlyFee: 5000, atRiskPct: null, npsSharePct: 50, npsMin: 7, kpis: [] }), [{ clause: "Retainer fee", subs: ["Monthly Payable Fee: $5,000 + GST."] }])
  const npsOnly = retainerLines({ monthlyFee: 5000, atRiskPct: 10, npsSharePct: 100, npsMin: 8, kpis: ["ignored"] })
  assert.equal(npsOnly.length, 2)
  assert.ok(!npsOnly[1].subs.some((x) => x.includes("Business")))
})

test("retainer only, no audit, no rollover, services and other terms", async () => {
  const out = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Services-Agreement.dotx`), "agreement", {
    ...input,
    pricing: "retainer_only",
    retainer: { monthlyFee: 15100, atRiskPct: 10, npsSharePct: 50, npsMin: 7, kpis: [] },
    auditRights: false,
    rollover: false,
    inScope: ["search", "social", "b", "p"],
    otherTerms: ["Fees are reviewed each July."],
  })
  assert.deepEqual(out.leftUnfilled, [])
  const { xml } = await text(out.bytes)
  for (const s of [
    "Monthly Payable Fee: $15,100 + GST.",
    "Performance related incentive payment (PRIP)",
    "The Agency will not charge an activation fee or retain agency commission",
    "Other agreed terms",
    "Fees are reviewed each July.",
    "EDM platform management and sending",
    ">Responsibility<",
  ]) assert.ok(xml.includes(s), s)
  for (const s of ["For the buying of", "Rollover:", "Responsibility and Audit", "inspect or appoint an independent third party"]) assert.ok(!xml.includes(s), s)
  // Television is in the core list, so it is not repeated in the outside list; Radio is outside.
  assert.equal((xml.match(/>Television</g) ?? []).length, 1)
  assert.ok(xml.indexOf(">Television<") < xml.indexOf("The Agency may also provide Services"))
  assert.ok(xml.indexOf(">Radio<") > xml.indexOf("The Agency may also provide Services"))
  assert.equal((xml.match(/<w:t[ >]/g) ?? []).length, (xml.match(/<\/w:t>/g) ?? []).length)
})

test("rollover keeps its own notice days; everything in scope drops the outside list", async () => {
  const all = ["search", "social", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p"] as ContractInput["inScope"]
  const out = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Services-Agreement.dotx`), "agreement", { ...input, rolloverDays: 30, inScope: all })
  const { xml } = await text(out.bytes)
  assert.ok(xml.includes("is not received 30 days prior"))
  assert.ok(!xml.includes("The Agency may also provide Services"))
  assert.ok(xml.includes("Responsibility and Audit"))
})

test("fixed cost: no fee or commission clause, the fixed cost wording instead", async () => {
  const out = await fillContract(readFileSync(`${ASSETS}/Assembled-Media-Services-Agreement.dotx`), "agreement", { ...input, pricing: "fixed_cost" })
  assert.deepEqual(out.leftUnfilled, [])
  const { xml } = await text(out.bytes)
  for (const s of ["Media costs", "Media is charged at the fixed cost set out in each media plan approved by the Client."]) assert.ok(xml.includes(s), s)
  for (const s of ["For the buying of", "activation fee", "retain that agency commission", "Nett Cost to Client"]) assert.ok(!xml.includes(s), s)
})

test("scope lines come from the channel rows (Q685), two contract-only rows (Q686)", () => {
  const offline = CHANNEL_MIX.filter((c) => c.group === "offline").map((c) => c.key)
  assert.deepEqual(offline.slice(-2), ["catalogues", "otherMedia"])
  assert.equal(CHANNEL_MIX.findIndex((c) => c.key === "otherMedia") + 1, CHANNEL_MIX.findIndex((c) => c.group === "digital"))
  assert.equal(serviceOfChannel("newspaper"), "e")
  assert.equal(serviceOfChannel("progOoh"), "d")
  assert.equal(serviceOfChannel(null), "h")
  assert.deepEqual(scopeOf([{ key: "magazines" }, { key: "search" }, { key: "bvod" }], ["l", "a"]), ["search", "a", "e", "l"])
})

test("the agreement panel in plain words, and what is missing", () => {
  const base = { legalName: "Revel Pty Ltd", abn: "1", address: "x", startDate: "2026-12-16", termYears: 3, noticeDays: 90, paymentDays: 30, services: [], retainer: null, auditRights: true, rollover: true, rolloverDays: 90, otherTerms: [] }
  const fees = agreementSummary({ ...base, pricing: "fees", feeRows: [{ channel: "Paid Search", key: "search", feePct: 10, commission: false }, { channel: "Radio", key: "radio", feePct: null, commission: true }, { channel: "Cinema", key: "cinema", feePct: null, commission: false }] })
  assert.equal(fees.parts[1].text, "Paid Search: an activation fee of 10%. Radio: agency commission retained. Cinema: in scope, no fee or commission.")
  assert.deepEqual(fees.missing, [])
  const fixed = agreementSummary({ ...base, legalName: "", pricing: "fixed_cost", feeRows: [] })
  assert.equal(fixed.parts[1].title, "Media costs")
  assert.deepEqual(fixed.missing, ["client legal name", "a channel or service in scope"])
  assert.deepEqual(agreementSummary({ ...base, pricing: "retainer_only", feeRows: [{ channel: "Radio", key: "radio", feePct: null, commission: false }] }).missing, ["the retainer's monthly fee"])
})

test("copy from a client reads old and new saved drafts", () => {
  const old = commercialTermsOf({ feesOn: true, feeRows: [{ channel: "Radio", feePct: null, commissionPct: 10 }, { channel: "Cinema", feePct: null, commissionPct: null }], inScope: ["search", "l"], auditRights: false })
  // Radio by its rate; Paid Search from the old scope line "search", which had no rate.
  assert.deepEqual(old?.feeRows, [{ channel: "Radio", key: "radio", feePct: null, commission: true }, { channel: "Paid Search", key: "search", feePct: null, commission: false }])
  assert.deepEqual(old?.services, ["l"])
  assert.equal(old?.pricing, "fees")
  assert.equal(old?.auditRights, false)
  assert.equal(commercialTermsOf({ feesOn: false })?.pricing, "retainer_only")
  const now = commercialTermsOf({ pricing: "fixed_cost", feeRows: [{ channel: "Cinema", key: "cinema", feePct: null, commission: false }] })
  assert.deepEqual(now?.feeRows, [{ channel: "Cinema", key: "cinema", feePct: null, commission: false }])
  assert.equal(commercialTermsOf(null), null)
  const typed = commercialTermsOf({ pricing: "fees", feeRows: [{ channel: "Radio", key: null, feePct: 5, commission: false }] })
  assert.equal(typed?.feeRows[0].key, null)
})
