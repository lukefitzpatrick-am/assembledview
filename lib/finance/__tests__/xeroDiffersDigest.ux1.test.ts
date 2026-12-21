import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { buildCampaignMonths, type CmInvoice, type CmRecord } from "../xeroCampaignMonth"
import { runXeroDiffersDigest } from "../xeroDiffersDigest"
import { buildXeroDiffersEmails, type XeroCheckLine } from "../xeroDiffersDigestEmail"

const FIRST_MONDAY = new Date("2026-11-30T01:30:00.000Z") // 12:30 Monday 30 Nov, Melbourne: before the first send
const MONDAY = new Date("2026-12-07T01:30:00.000Z") // 12:30 Monday 7 Dec, Melbourne: the first send
const TUESDAY = new Date("2026-12-08T01:30:00.000Z")
const OPS = ["luke@example.com"]

const owners: Record<number, [string, string | null]> = {
  7: ["Simmone Logue", "sam@example.com"],
  8: ["Other", "Jo@Example.com"],
}

function lines(records: CmRecord[], invoices: CmInvoice[]): XeroCheckLine[] {
  return buildCampaignMonths({ records, invoices, todayYmd: "2026-12-21" }).map((m) => ({
    ...m,
    clientName: m.clientId == null ? null : owners[m.clientId]?.[0] ?? null,
    ownerEmail: m.clientId == null ? null : owners[m.clientId]?.[1] ?? null,
  }))
}

function rec(p: Partial<CmRecord> & Pick<CmRecord, "invoiceKey" | "billingMonth" | "approvedAmountCents">): CmRecord {
  return { clientId: 7, mbaNumber: "SML001", scheduleMonthCents: null, legacyBilledCents: null, resolution: null, matchedBy: null, matchedXeroInvoiceId: null, ...p }
}

function inv(p: Partial<CmInvoice> & Pick<CmInvoice, "xeroInvoiceId" | "issueDate" | "subTotalCents">): CmInvoice {
  return { invoiceNumber: p.xeroInvoiceId.toUpperCase(), status: "AUTHORISED", campaign: "SML001", clientId: 7, contactName: "Simmone Logue", ...p }
}

const sample = () =>
  lines(
    [
      rec({ invoiceKey: "media:SML001:2026-11", billingMonth: "2026-11", approvedAmountCents: 1_371_684 }),
      rec({ invoiceKey: "media:SML001:2026-10", billingMonth: "2026-10", approvedAmountCents: 500_000 }),
      rec({ invoiceKey: "media:OTH001:2026-10", mbaNumber: "OTH001", clientId: 8, billingMonth: "2026-10", approvedAmountCents: 900_000 }),
      rec({ invoiceKey: "media:OTH001:2026-09", mbaNumber: "OTH001", clientId: 8, billingMonth: "2026-09", approvedAmountCents: 200_000 }),
    ],
    [
      inv({ xeroInvoiceId: "inv-1", issueDate: "2026-11-30", subTotalCents: 1_329_755 }),
      inv({ xeroInvoiceId: "inv-2", issueDate: "2026-10-31", subTotalCents: 500_000 }),
      inv({ xeroInvoiceId: "inv-3", issueDate: "2026-10-31", subTotalCents: 100, campaign: "OTH001", clientId: 8 }),
      inv({ xeroInvoiceId: "inv-9", issueDate: "2026-11-20", subTotalCents: 50_000, campaign: null, clientId: null, contactName: "Acme Pty Ltd" }),
    ],
  )

describe("UX1 buildXeroDiffersEmails (E2)", () => {
  it("sends each owner their clients only, and ops everything including unowned lines", () => {
    const emails = buildXeroDiffersEmails({ lines: sample(), opsRecipients: OPS, baseUrl: "https://av.example/" })
    assert.deepEqual(emails.map((e) => e.to), ["jo@example.com", "sam@example.com", "luke@example.com"])
    const sam = emails[1]!
    assert.equal(sam.lines, 1)
    assert.match(sam.text, /1 agree, 0 differ by \$1,000 or more, 1 differ by less/)
    assert.match(sam.text, /Simmone Logue SML001, Nov 2026: AV \$13,716\.84, Xero \$13,297\.55, Xero is -\$419\.29\. One invoice \(INV-1\), \$419\.29 under\./)
    assert.equal(sam.subject, "Xero check: 1 differ")
    assert.match(sam.html, /https:\/\/av\.example\/finance\/in-xero/)
    const ops = emails[2]!
    assert.equal(ops.lines, 4)
    assert.match(ops.text, /Amounts differ \(\$1,000 or more\), biggest first\n.*\n- Other OTH001, Oct 2026: AV \$9,000\.00, Xero \$1\.00/)
    assert.match(ops.text, /Approved in AV, not in Xero yet \(months that have ended\)\n- Other OTH001, Sep 2026: AV \$2,000\.00\. No Xero invoice with this MBA\./)
    assert.match(ops.text, /In Xero, no campaign\n- Acme Pty Ltd, Nov 2026: Xero \$500\.00\. No MBA in the reference \(INV-9\)\. Add the MBA in Xero or assign it in AV\./)
    assert.equal(ops.subject, "Xero check: 2 differ, 1 not in Xero, 1 no campaign")
  })

  it("an owner on the ops list gets one email, the full one", () => {
    owners[8] = ["Other", "LUKE@example.com"]
    try {
      const emails = buildXeroDiffersEmails({ lines: sample().filter((l) => l.clientId === 8), opsRecipients: OPS, baseUrl: "" })
      assert.deepEqual(emails.map((e) => e.to), ["luke@example.com"])
      assert.doesNotMatch(emails[0]!.html, /href/)
    } finally {
      owners[8] = ["Other", "Jo@Example.com"]
    }
  })

  it("escapes names in the HTML", () => {
    const [email] = buildXeroDiffersEmails({
      lines: lines([], [inv({ xeroInvoiceId: "x", issueDate: "2026-11-02", subTotalCents: 100, campaign: null, clientId: null, contactName: "<b>Bad</b>" })]),
      opsRecipients: OPS,
      baseUrl: "",
    })
    assert.match(email!.html, /&lt;b&gt;Bad&lt;\/b&gt;/)
  })

  it("a month billed early or late is one line for both months", () => {
    const pair = lines(
      [
        rec({ invoiceKey: "o", mbaNumber: "BICAU006", billingMonth: "2026-10", approvedAmountCents: 10_000_000 }),
        rec({ invoiceKey: "n", mbaNumber: "BICAU006", billingMonth: "2026-11", approvedAmountCents: 8_241_761 }),
      ],
      [inv({ xeroInvoiceId: "inv-1519", issueDate: "2026-10-31", subTotalCents: 18_345_784, campaign: "BICAU006" })],
    )
    const [email] = buildXeroDiffersEmails({ lines: pair, opsRecipients: OPS, baseUrl: "" })
    assert.equal(email!.lines, 1)
    assert.match(
      email!.text,
      /Billed a month early or late\n.*\n- Simmone Logue BICAU006, Oct 2026 and Nov 2026: AV \$182,417\.61, Xero \$183,457\.84 \(Oct 2026 Xero is \+\$83,457\.84, Nov 2026 Xero is -\$82,417\.61\)\./,
    )
  })

  it("only agreeing months is no email", () => {
    const agreeing = lines([rec({ invoiceKey: "k", billingMonth: "2026-10", approvedAmountCents: 500_000 })], [inv({ xeroInvoiceId: "i", issueDate: "2026-10-31", subTotalCents: 500_050 })])
    assert.deepEqual(buildXeroDiffersEmails({ lines: agreeing, opsRecipients: OPS, baseUrl: "" }), [])
  })
})

describe("UX1 runXeroDiffersDigest", () => {
  const base = {
    now: MONDAY,
    load: async () => sample().filter((l) => l.clientId === 7),
    opsRecipients: OPS,
    baseUrl: "",
    claimWeek: async () => true,
  }

  it("not Monday, before 7 Dec, nothing to report and a week already claimed send nothing", async () => {
    const sent: string[] = []
    const send = async (e: { to: string }) => void sent.push(e.to)
    assert.deepEqual(await runXeroDiffersDigest({ ...base, send, now: TUESDAY }), { skipped: "not Monday" })
    assert.deepEqual(await runXeroDiffersDigest({ ...base, send, now: FIRST_MONDAY }), { skipped: "before first send" })
    assert.deepEqual(await runXeroDiffersDigest({ ...base, send, load: async () => [] }), { skipped: "nothing to report" })
    assert.deepEqual(await runXeroDiffersDigest({ ...base, send, claimWeek: async () => false }), { skipped: "already sent" })
    assert.deepEqual(sent, [])
  })

  it("claims the Melbourne Monday once, sends each email, and counts a failed send without stopping", async () => {
    const claims: Array<[string, string[]]> = []
    const result = await runXeroDiffersDigest({
      ...base,
      claimWeek: async (monday, recipients) => {
        claims.push([monday, recipients])
        return true
      },
      send: async (e) => {
        if (e.to === "sam@example.com") throw new Error("smtp down")
      },
    })
    assert.deepEqual(claims, [["2026-12-07", ["sam@example.com", "luke@example.com"]]])
    assert.deepEqual(result, { sent: 1, failed: 1 })
  })
})
