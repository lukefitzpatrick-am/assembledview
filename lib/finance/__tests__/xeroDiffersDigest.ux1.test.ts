import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { runXeroDiffersDigest } from "../xeroDiffersDigest"
import { buildXeroDiffersEmails, groupDiffers, type DiffersRow, type UnlinkedRow } from "../xeroDiffersDigestEmail"

const FIRST_MONDAY = new Date("2026-11-30T01:30:00.000Z") // 12:30 Monday 30 Nov, Melbourne: before the first send
const MONDAY = new Date("2026-12-07T01:30:00.000Z") // 12:30 Monday 7 Dec, Melbourne: the first send
const TUESDAY = new Date("2026-12-08T01:30:00.000Z")
const OPS = ["luke@example.com"]

function rec(p: Partial<DiffersRow> & Pick<DiffersRow, "xeroInvoiceId" | "xeroCents">): DiffersRow {
  return {
    invoiceNumber: "INV-1",
    issueDate: "2026-11-05",
    mbaNumber: "SML001",
    approvedAmountCents: null,
    scheduleMonthCents: null,
    legacyBilledCents: null,
    clientId: 7,
    clientName: "Simmone Logue",
    ownerEmail: "sam@example.com",
    ...p,
  }
}

function unl(p: Partial<UnlinkedRow> = {}): UnlinkedRow {
  return {
    xeroInvoiceId: "x-u",
    invoiceNumber: "INV-9",
    issueDate: "2026-11-20",
    xeroCents: 50_000,
    mbaNumber: null,
    contactName: "Acme Pty Ltd",
    clientId: null,
    clientName: null,
    ownerEmail: null,
    ...p,
  }
}

describe("UX1 groupDiffers", () => {
  it("shows the SML001 November gap: approved $13,716.84, keyed $13,297.55", () => {
    const [inv] = groupDiffers([rec({ xeroInvoiceId: "a", xeroCents: 1_329_755, approvedAmountCents: 1_371_684 })])
    assert.equal(inv.expectedCents - inv.xeroCents, 41_929)
  })

  it("sums several records matched to one invoice and lists each MBA once", () => {
    const out = groupDiffers([
      rec({ xeroInvoiceId: "n", xeroCents: 30_000, approvedAmountCents: 10_000, mbaNumber: "A1" }),
      rec({ xeroInvoiceId: "n", xeroCents: 30_000, scheduleMonthCents: 10_000, mbaNumber: "A1" }),
      rec({ xeroInvoiceId: "n", xeroCents: 30_000, legacyBilledCents: 5_000, mbaNumber: "B2" }),
    ])
    assert.equal(out.length, 1)
    assert.equal(out[0].expectedCents, 25_000)
    assert.deepEqual(out[0].mbaNumbers, ["A1", "B2"])
  })

  it("drops invoices within the $1 tolerance and records with no expected amount, biggest gap first", () => {
    const out = groupDiffers([
      rec({ xeroInvoiceId: "ok", xeroCents: 10_000, approvedAmountCents: 10_050 }),
      rec({ xeroInvoiceId: "none", xeroCents: 10_000 }),
      rec({ xeroInvoiceId: "small", xeroCents: 10_000, approvedAmountCents: 12_000 }),
      rec({ xeroInvoiceId: "big", xeroCents: 10_000, approvedAmountCents: 90_000 }),
    ])
    assert.deepEqual(out.map((i) => i.xeroInvoiceId), ["big", "small"])
  })
})

describe("UX1 buildXeroDiffersEmails", () => {
  it("sends each owner their clients only, and ops everything including unowned rows", () => {
    const emails = buildXeroDiffersEmails({
      differs: [
        rec({ xeroInvoiceId: "a", xeroCents: 1_329_755, approvedAmountCents: 1_371_684 }),
        rec({ xeroInvoiceId: "b", xeroCents: 100, approvedAmountCents: 9_000, clientId: 8, clientName: "Other", ownerEmail: "Jo@Example.com" }),
      ],
      unlinked: [unl()],
      opsRecipients: OPS,
      baseUrl: "https://av.example/",
    })
    assert.deepEqual(emails.map((e) => e.to), ["jo@example.com", "sam@example.com", "luke@example.com"])
    const sam = emails[1]
    assert.equal(sam.differs, 1)
    assert.equal(sam.unlinked, 0)
    assert.match(sam.text, /Simmone Logue \(SML001\): INV-1 in Xero \$13,297\.55, expected \$13,716\.84, Xero is -\$419\.29/)
    assert.equal(sam.subject, "Xero check: 1 differ")
    assert.match(sam.html, /https:\/\/av\.example\/finance\/in-xero/)
    const ops = emails[2]
    assert.equal(ops.differs, 2)
    assert.equal(ops.unlinked, 1)
    assert.match(ops.text, /Acme Pty Ltd \(no MBA in the reference\): INV-9, \$500\.00/)
    assert.equal(ops.subject, "Xero check: 2 differ, 1 unmatched")
  })

  it("an owner on the ops list gets one email, the full one", () => {
    const emails = buildXeroDiffersEmails({
      differs: [rec({ xeroInvoiceId: "a", xeroCents: 100, approvedAmountCents: 9_000, ownerEmail: "LUKE@example.com" })],
      unlinked: [],
      opsRecipients: OPS,
      baseUrl: "",
    })
    assert.deepEqual(emails.map((e) => e.to), ["luke@example.com"])
    assert.doesNotMatch(emails[0].html, /href/)
  })

  it("escapes names in the HTML", () => {
    const [email] = buildXeroDiffersEmails({ differs: [], unlinked: [unl({ contactName: "<b>Bad</b>" })], opsRecipients: OPS, baseUrl: "" })
    assert.match(email.html, /&lt;b&gt;Bad&lt;\/b&gt;/)
  })

  it("nothing to report is no email", () => {
    assert.deepEqual(buildXeroDiffersEmails({ differs: [], unlinked: [], opsRecipients: OPS, baseUrl: "" }), [])
  })
})

describe("UX1 runXeroDiffersDigest", () => {
  const data = { differs: [rec({ xeroInvoiceId: "a", xeroCents: 100, approvedAmountCents: 9_000 })], unlinked: [] }
  const base = {
    paused: false,
    now: MONDAY,
    load: async () => data,
    opsRecipients: OPS,
    baseUrl: "",
    claimWeek: async () => true,
  }

  it("Q877: paused by default, sends nothing and loads nothing", async () => {
    const sent: string[] = []
    let loaded = false
    const result = await runXeroDiffersDigest({
      now: MONDAY,
      load: async () => {
        loaded = true
        return data
      },
      opsRecipients: OPS,
      baseUrl: "",
      claimWeek: async () => true,
      send: async (e) => void sent.push(e.to),
    })
    assert.deepEqual(result, { skipped: "paused" })
    assert.equal(loaded, false)
    assert.deepEqual(sent, [])
  })

  it("not Monday, before 7 Dec, nothing to report and a week already claimed send nothing", async () => {
    const sent: string[] = []
    const send = async (e: { to: string }) => void sent.push(e.to)
    assert.deepEqual(await runXeroDiffersDigest({ ...base, send, now: TUESDAY }), { skipped: "not Monday" })
    assert.deepEqual(await runXeroDiffersDigest({ ...base, send, now: FIRST_MONDAY }), { skipped: "before first send" })
    assert.deepEqual(
      await runXeroDiffersDigest({ ...base, send, load: async () => ({ differs: [], unlinked: [] }) }),
      { skipped: "nothing to report" },
    )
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

describe("UX1 groupDiffers unknown records", () => {
  it("an invoice where any matched record has no expected amount is left out, never a part sum", () => {
    const out = groupDiffers([
      rec({ xeroInvoiceId: "p", xeroCents: 90_000, approvedAmountCents: 10_000 }),
      rec({ xeroInvoiceId: "p", xeroCents: 90_000 }),
    ])
    assert.deepEqual(out, [])
  })
})
