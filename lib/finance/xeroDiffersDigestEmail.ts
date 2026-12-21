/**
 * Pure half of the weekly Xero check email (`xeroDiffersDigest.ts`), layout E2
 * (Q873, Luke, 21 Dec 2026): one line per campaign and month, grouped by what
 * to do. Totals at the top; gaps of $1,000 or more first, biggest first;
 * smaller gaps folded below (Q874); then months billed early or late, app
 * billing not in Xero yet (ended months only, Q875) and Xero invoices with no
 * campaign. Agreeing and resolved months are counted, never listed. Amounts
 * are ex-GST.
 */
import {
  BIG_GAP_CENTS,
  monthLabel,
  needsAction,
  signedMoney,
  type CampaignMonth,
} from "@/lib/finance/xeroCampaignMonth"
import { formatMoney } from "@/lib/format/money"
import { fromCents } from "@/lib/money"

export type XeroCheckLine = CampaignMonth & { clientName: string | null; ownerEmail: string | null }

export type XeroDiffersEmail = { to: string; subject: string; html: string; text: string; lines: number }

const money = (cents: number) => formatMoney(fromCents(cents))

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function who(l: XeroCheckLine): string {
  const client = l.clientName?.trim() || l.contactName?.trim() || (l.clientId == null ? "No client link" : `Client ${l.clientId}`)
  return l.campaign ? `${client} ${l.campaign}` : client
}

/** A month billed early or late with its partner: one line for both months. */
function pairLine(l: XeroCheckLine, partner: XeroCheckLine | undefined): string {
  if (!partner) return line(l)
  const av = l.avCents + partner.avCents
  const xero = l.xeroCents + partner.xeroCents
  const months = `${monthLabel(l.month)} and ${monthLabel(partner.month)}`
  const each = [l, partner].map((m) => `${monthLabel(m.month)} Xero is ${signedMoney(m.gapCents)}`).join(", ")
  return `${who(l)}, ${months}: AV ${money(av)}, Xero ${money(xero)} (${each}). ${l.reason} ${l.nextStep}`
}

function line(l: XeroCheckLine): string {
  const head = `${who(l)}, ${monthLabel(l.month)}:`
  const figures =
    l.kind === "not_in_xero"
      ? `AV ${money(l.avCents)}.`
      : l.kind === "no_av_billing" || l.kind === "no_campaign"
        ? `Xero ${money(l.xeroCents)}.`
        : `AV ${money(l.avCents)}, Xero ${money(l.xeroCents)}, Xero is ${signedMoney(l.gapCents)}.`
  return [head, figures, l.reason, l.nextStep].filter(Boolean).join(" ")
}

type Section = { title: string; note: string; lines: string[] }

function sections(lines: XeroCheckLine[]): { sections: Section[]; counts: Record<string, number> } {
  const open = lines.filter(needsAction)
  const gaps = open.filter((l) => !l.pairedMonth && (l.kind === "differs" || l.kind === "no_av_billing"))
  const big = gaps.filter((l) => Math.abs(l.gapCents) >= BIG_GAP_CENTS)
  const small = gaps.filter((l) => Math.abs(l.gapCents) < BIG_GAP_CENTS)
  // A pair is one line, under its first month, while either month is open.
  const partnerOf = (l: XeroCheckLine) => lines.find((p) => p.key === `${l.key.slice(0, l.key.lastIndexOf("|"))}|${l.pairedMonth}`)
  const paired = lines.filter((l) => {
    if (!l.pairedMonth || l.month > l.pairedMonth) return false
    const partner = partnerOf(l)
    return needsAction(l) || (partner != null && needsAction(partner))
  })
  const notInXero = open.filter((l) => !l.pairedMonth && l.kind === "not_in_xero")
  const noCampaign = open.filter((l) => !l.pairedMonth && l.kind === "no_campaign")
  const counts = {
    agree: lines.filter((l) => l.kind === "agrees" || l.resolved).length,
    big: big.length,
    small: small.length,
    paired: paired.length,
    notInXero: notInXero.length,
    noCampaign: noCampaign.length,
  }
  return {
    counts,
    sections: [
      { title: "Amounts differ ($1,000 or more), biggest first", note: "All the campaign's Xero invoices that month, added up, against what AV billed.", lines: big.map(line) },
      { title: "Smaller gaps (under $1,000)", note: "", lines: small.map(line) },
      { title: "Billed a month early or late", note: "One month is over and the next under by about the same amount.", lines: paired.map((l) => pairLine(l, partnerOf(l))) },
      { title: "Approved in AV, not in Xero yet (months that have ended)", note: "", lines: notInXero.map(line) },
      { title: "In Xero, no campaign", note: "", lines: noCampaign.map(line) },
    ].filter((s) => s.lines.length > 0),
  }
}

function build(to: string, lines: XeroCheckLine[], base: string, whose: string): XeroDiffersEmail | null {
  const { sections: parts, counts } = sections(lines)
  if (parts.length === 0) return null
  const link = base ? `${base}/finance/in-xero` : ""
  const intro = `This week's Xero check for ${whose}, from ${monthLabel(lines.reduce((m, l) => (l.month < m ? l.month : m), lines[0]!.month))}, ex GST. Each line is one campaign in one month: all its Xero invoices added up against what AV billed.`
  const totals = [
    `${counts.agree} agree`,
    `${counts.big} differ by $1,000 or more`,
    `${counts.small} differ by less`,
    `${counts.paired} billed a month early or late`,
    `${counts.notInXero} not in Xero yet`,
    `${counts.noCampaign} in Xero with no campaign`,
  ].join(", ")
  const html = [
    `<p>${escapeHtml(intro)}</p>`,
    `<p><strong>${escapeHtml(totals)}.</strong></p>`,
    ...parts.flatMap((s) => [
      `<h3>${escapeHtml(s.title)}</h3>`,
      s.note ? `<p>${escapeHtml(s.note)}</p>` : "",
      "<ul>",
      ...s.lines.map((l) => `<li>${escapeHtml(l)}</li>`),
      "</ul>",
    ]),
    link ? `<p><a href="${escapeHtml(link)}">Open Finance &gt; Bill &gt; In Xero</a></p>` : "",
  ]
    .filter(Boolean)
    .join("\n")
  const text = [intro, `${totals}.`, ...parts.flatMap((s) => ["", s.title, ...(s.note ? [s.note] : []), ...s.lines.map((l) => `- ${l}`)]), link ? `\n${link}` : ""].join("\n")
  const lineCount = parts.reduce((n, s) => n + s.lines.length, 0)
  const subjectParts = [
    counts.big + counts.small ? `${counts.big + counts.small} differ` : "",
    counts.notInXero ? `${counts.notInXero} not in Xero` : "",
    counts.noCampaign ? `${counts.noCampaign} no campaign` : "",
    counts.paired ? `${counts.paired} early or late` : "",
  ].filter(Boolean)
  return { to, subject: `Xero check: ${subjectParts.join(", ")}`, html, text, lines: lineCount }
}

/**
 * One email per finance owner covering their clients, and one to each ops
 * address with every line. An owner who is also on the ops list gets only the
 * full one. Nothing to act on sends nothing.
 */
export function buildXeroDiffersEmails(input: {
  lines: readonly XeroCheckLine[]
  opsRecipients: readonly string[]
  baseUrl: string
}): XeroDiffersEmail[] {
  const lines = [...input.lines]
  if (!lines.some(needsAction)) return []
  const base = input.baseUrl.trim().replace(/\/$/, "")
  const ops = new Set(input.opsRecipients.map((e) => e.trim().toLowerCase()).filter(Boolean))
  const owners = new Set<string>()
  for (const l of lines) {
    const owner = l.ownerEmail?.trim().toLowerCase()
    if (owner && !ops.has(owner) && needsAction(l)) owners.add(owner)
  }
  const mine = (owner: string) => (l: XeroCheckLine) => l.ownerEmail?.trim().toLowerCase() === owner
  return [
    ...[...owners].sort().map((owner) => build(owner, lines.filter(mine(owner)), base, "the clients you own")),
    ...[...ops].map((to) => build(to, lines, base, "every client")),
  ].filter((e): e is XeroDiffersEmail => e != null)
}
