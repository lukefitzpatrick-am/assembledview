/**
 * UX1: pure half of the weekly Xero check email (`xeroDiffersDigest.ts`).
 * Differs rows are per app record; an invoice that several records matched
 * (N:1) is one line, its expected amount the sum of each record's
 * `expectedAmount`. Amounts are ex-GST cents, as the matcher compares them.
 */
import { formatMoney } from "@/lib/format/money"
import { fromCents } from "@/lib/money"
import { expectedAmount, XERO_MATCH_TOLERANCE_CENTS } from "@/lib/finance/sections/xeroBillingMatch"

type Who = { clientId: number | null; clientName: string | null; ownerEmail: string | null }

export type DiffersRow = Who & {
  xeroInvoiceId: string
  invoiceNumber: string | null
  issueDate: string | null
  xeroCents: number
  mbaNumber: string | null
  approvedAmountCents: number | null
  scheduleMonthCents: number | null
  legacyBilledCents: number | null
}

export type UnlinkedRow = Who & {
  xeroInvoiceId: string
  invoiceNumber: string | null
  issueDate: string | null
  xeroCents: number
  mbaNumber: string | null
  contactName: string | null
}

export type DiffersInvoice = Who & {
  xeroInvoiceId: string
  invoiceNumber: string | null
  issueDate: string | null
  mbaNumbers: string[]
  expectedCents: number
  xeroCents: number
}

export type XeroDiffersEmail = { to: string; subject: string; html: string; text: string; differs: number; unlinked: number }

/** One line per Xero invoice; drops any that now agree within the $1 tolerance or where any record has no expected amount. */
export function groupDiffers(rows: readonly DiffersRow[]): DiffersInvoice[] {
  const byInvoice = new Map<string, DiffersInvoice>()
  // As the matcher's own sum: one record with no expected amount leaves the whole invoice unknown, never a part sum.
  const unknown = new Set<string>()
  for (const row of rows) {
    const expected = expectedAmount(row)
    if (!expected) {
      unknown.add(row.xeroInvoiceId)
      continue
    }
    const hit = byInvoice.get(row.xeroInvoiceId)
    if (hit) {
      hit.expectedCents += expected.cents
      if (row.mbaNumber && !hit.mbaNumbers.includes(row.mbaNumber)) hit.mbaNumbers.push(row.mbaNumber)
      continue
    }
    byInvoice.set(row.xeroInvoiceId, {
      xeroInvoiceId: row.xeroInvoiceId,
      invoiceNumber: row.invoiceNumber,
      issueDate: row.issueDate,
      mbaNumbers: row.mbaNumber ? [row.mbaNumber] : [],
      expectedCents: expected.cents,
      xeroCents: row.xeroCents,
      clientId: row.clientId,
      clientName: row.clientName,
      ownerEmail: row.ownerEmail,
    })
  }
  return [...byInvoice.values()]
    .filter((inv) => !unknown.has(inv.xeroInvoiceId))
    .filter((inv) => Math.abs(inv.xeroCents - inv.expectedCents) > XERO_MATCH_TOLERANCE_CENTS)
    .sort((a, b) => Math.abs(b.xeroCents - b.expectedCents) - Math.abs(a.xeroCents - a.expectedCents))
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

const money = (cents: number) => formatMoney(fromCents(cents))
const signed = (cents: number) => `${cents > 0 ? "+" : cents < 0 ? "-" : ""}${money(Math.abs(cents))}`
const clientLabel = (w: Who) => w.clientName?.trim() || (w.clientId == null ? "No client link" : `Client ${w.clientId}`)

function differsLine(inv: DiffersInvoice): string {
  const mba = inv.mbaNumbers.length ? ` (${inv.mbaNumbers.join(", ")})` : ""
  return `${clientLabel(inv)}${mba}: ${inv.invoiceNumber ?? "No number"} in Xero ${money(inv.xeroCents)}, expected ${money(inv.expectedCents)}, Xero is ${signed(inv.xeroCents - inv.expectedCents)}`
}

function unlinkedLine(row: UnlinkedRow): string {
  const who = row.clientId == null ? row.contactName?.trim() || "No client link" : clientLabel(row)
  const mba = row.mbaNumber ? ` (${row.mbaNumber})` : " (no MBA in the reference)"
  return `${who}${mba}: ${row.invoiceNumber ?? "No number"}, ${money(row.xeroCents)}, issued ${row.issueDate ?? "no date"}`
}

function build(to: string, differs: DiffersInvoice[], unlinked: UnlinkedRow[], base: string, whose: string): XeroDiffersEmail {
  const link = base ? `${base}/finance/in-xero` : ""
  const intro = `This week's Xero check for ${whose}. Amounts exclude GST.`
  const sections: Array<{ title: string; note: string; lines: string[] }> = [
    {
      title: `${differs.length} Xero ${differs.length === 1 ? "invoice differs" : "invoices differ"} from what the app expected`,
      note: "Each was keyed in Xero at a different amount from the approved billing. Fix the Xero invoice, or adopt the Xero figure or dispute it in Clients billing > In Xero.",
      lines: differs.map(differsLine),
    },
    {
      title: `${unlinked.length} recent Xero ${unlinked.length === 1 ? "invoice matches" : "invoices match"} no app billing`,
      note: "Issued in the last 60 days. Check the MBA in the reference, or assign it in Clients billing > In Xero.",
      lines: unlinked.map(unlinkedLine),
    },
  ].filter((s) => s.lines.length > 0)

  const html = [
    `<p>${escapeHtml(intro)}</p>`,
    ...sections.flatMap((s) => [
      `<h3>${escapeHtml(s.title)}</h3>`,
      `<p>${escapeHtml(s.note)}</p>`,
      "<ul>",
      ...s.lines.map((l) => `<li>${escapeHtml(l)}</li>`),
      "</ul>",
    ]),
    link ? `<p><a href="${escapeHtml(link)}">Open Clients billing &gt; In Xero</a></p>` : "",
  ].join("\n")
  const text = [intro, ...sections.flatMap((s) => ["", s.title, s.note, ...s.lines.map((l) => `- ${l}`)]), link ? `\n${link}` : ""].join("\n")
  const parts = [differs.length ? `${differs.length} differ` : "", unlinked.length ? `${unlinked.length} unmatched` : ""].filter(Boolean)
  return { to, subject: `Xero check: ${parts.join(", ")}`, html, text, differs: differs.length, unlinked: unlinked.length }
}

/**
 * One email per finance owner covering their clients, and one to each ops
 * address with every row. An owner who is also on the ops list gets only the
 * full one. Nothing to report sends nothing.
 */
export function buildXeroDiffersEmails(input: {
  differs: readonly DiffersRow[]
  unlinked: readonly UnlinkedRow[]
  opsRecipients: readonly string[]
  baseUrl: string
}): XeroDiffersEmail[] {
  const differs = groupDiffers(input.differs)
  const unlinked = [...input.unlinked].sort((a, b) => (a.issueDate ?? "").localeCompare(b.issueDate ?? ""))
  if (differs.length === 0 && unlinked.length === 0) return []
  const base = input.baseUrl.trim().replace(/\/$/, "")
  const ops = new Set(input.opsRecipients.map((e) => e.trim().toLowerCase()).filter(Boolean))

  const owners = new Set<string>()
  for (const row of [...differs, ...unlinked]) {
    const owner = row.ownerEmail?.trim().toLowerCase()
    if (owner && !ops.has(owner)) owners.add(owner)
  }
  const mine = (owner: string) => (row: Who) => row.ownerEmail?.trim().toLowerCase() === owner
  return [
    ...[...owners].sort().map((owner) => build(owner, differs.filter(mine(owner)), unlinked.filter(mine(owner)), base, "the clients you own")),
    ...[...ops].map((to) => build(to, differs, unlinked, base, "every client")),
  ]
}
