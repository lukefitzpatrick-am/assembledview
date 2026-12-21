/**
 * Weekly Xero check email (UX1, rebuilt for Q870-879, 21 Dec 2026). On Monday
 * each client's finance owner gets one email listing their clients' campaign
 * months that need a look: all of a campaign's Xero invoices in a month added up
 * against what AV billed (`xeroCampaignMonth.ts`). The ops list (Luke) gets
 * every line, owned or not. One send per week: the first run claims the Monday
 * in report_digest_sends. Read only: nothing in finance or Xero changes.
 */
import "server-only"

import { sql } from "drizzle-orm"

import { getDb } from "@/db"
import { reportDigestSends } from "@/db/schema"
import { melbourneParts } from "@/lib/dates/melbourne"
import { getOpsEmailRecipients, sendHtmlEmail } from "@/lib/email/sendHtmlEmail"
import { loadXeroCheck } from "@/lib/finance/xeroCampaignMonth.server"
import { rowsOf } from "@/lib/xero/dbRows"

import { buildXeroDiffersEmails, type XeroCheckLine, type XeroDiffersEmail } from "./xeroDiffersDigestEmail"

const KIND = "xero_differs_digest"
/** The first Monday the email may go (Luke, 30 Nov 2026); earlier Mondays skip. */
const FIRST_SEND_MONDAY = "2026-12-07"

async function loadXeroCheckLines(todayYmd: string): Promise<XeroCheckLine[]> {
  const [check, ownerRows] = await Promise.all([
    loadXeroCheck(todayYmd),
    getDb().execute(sql`
      SELECT f.client_id, lower(t.email) AS email
      FROM client_finance_owners f
      JOIN team_members t ON t.id = f.team_member_id AND t.active
    `),
  ])
  const owners = new Map(
    rowsOf<{ client_id: number | string; email: string | null }>(ownerRows).map((r) => [Number(r.client_id), r.email]),
  )
  return check.months.map((m) => ({
    ...m,
    clientName: m.clientId == null ? null : check.clientNames.get(m.clientId) ?? null,
    ownerEmail: m.clientId == null ? null : owners.get(m.clientId) ?? null,
  }))
}

type Io = {
  now?: Date
  load?: (todayYmd: string) => Promise<XeroCheckLine[]>
  opsRecipients?: string[]
  baseUrl?: string
  claimWeek?: (monday: string, recipients: string[]) => Promise<boolean>
  send?: (email: XeroDiffersEmail) => Promise<void>
}

export type XeroDiffersRunResult =
  | { skipped: "not Monday" | "before first send" | "nothing to report" | "already sent" }
  | { sent: number; failed: number }

export async function runXeroDiffersDigest(io: Io = {}): Promise<XeroDiffersRunResult> {
  const parts = melbourneParts(io.now ?? new Date())
  if (parts.weekday !== 1) return { skipped: "not Monday" }
  if (parts.ymd < FIRST_SEND_MONDAY) return { skipped: "before first send" }
  const lines = await (io.load ?? loadXeroCheckLines)(parts.ymd)
  const emails = buildXeroDiffersEmails({
    lines,
    opsRecipients: io.opsRecipients ?? getOpsEmailRecipients(),
    baseUrl: io.baseUrl ?? process.env.APP_BASE_URL ?? "",
  })
  if (emails.length === 0) return { skipped: "nothing to report" }
  if (!(await (io.claimWeek ?? claimWeek)(parts.ymd, emails.map((e) => e.to)))) return { skipped: "already sent" }
  const send = io.send ?? ((e: XeroDiffersEmail) => sendHtmlEmail({ to: e.to, subject: e.subject, html: e.html, text: e.text }))
  let sent = 0
  let failed = 0
  for (const email of emails) {
    try {
      await send(email)
      sent += 1
    } catch (err) {
      failed += 1
      console.error("[xero-differs-digest] email failed", { to: email.to, err })
    }
  }
  if (sent === 0) console.error("[xero-differs-digest] every email failed; this week is claimed and will not retry", { failed })
  return { sent, failed }
}

async function claimWeek(monday: string, recipients: string[]): Promise<boolean> {
  const rows = await getDb()
    .insert(reportDigestSends)
    .values({ kind: KIND, periodStart: monday, recipients, runCount: recipients.length })
    .onConflictDoNothing()
    .returning({ kind: reportDigestSends.kind })
  return rows.length > 0
}
