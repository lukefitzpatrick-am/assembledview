/**
 * S17 Q1 A (switch `data_quality_owner_emails`, needs `data_quality_queue`):
 * on Monday mornings (Melbourne) each plan owner with overdue Data quality
 * items gets one email listing them. Unassigned items stay on the queue and
 * the digest. One send per week: the first run claims the week in
 * report_digest_sends, so a second run that Monday does nothing.
 */
import "server-only"

import { getDb } from "@/db"
import { reportDigestSends } from "@/db/schema"
import { melbourneParts } from "@/lib/dates/melbourne"
import { sendHtmlEmail } from "@/lib/email/sendHtmlEmail"
import { isFeatureOn } from "@/lib/features/server"

import { listOpenDataQualityItems } from "./items.server"
import { daysOpen, isOverdue, ruleLabel, type DataQualityItem } from "./rules"

const KIND = "data_quality_owner_emails"

export type OwnerEmail = { to: string; subject: string; html: string; text: string; count: number }

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/** One email per owner with an address and at least one overdue item, oldest item first. */
export function buildOwnerOverdueEmails(items: readonly DataQualityItem[], now: Date, baseUrl: string): OwnerEmail[] {
  const byOwner = new Map<string, DataQualityItem[]>()
  for (const item of items) {
    const to = item.ownerEmail?.trim().toLowerCase()
    if (!to || !isOverdue(item, now)) continue
    byOwner.set(to, [...(byOwner.get(to) ?? []), item])
  }
  const base = baseUrl.trim().replace(/\/$/, "")
  return [...byOwner.entries()].map(([to, own]) => {
    own.sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt))
    const count = own.length
    const lines = own.map((item) => {
      const what = `${item.mbaNumber}${item.clientName ? ` (${item.clientName})` : ""}: ${ruleLabel(item.ruleKey)}. ${item.message}`
      const age = `${daysOpen(item.firstSeenAt, now)} days open`
      return { what, age, href: base ? `${base}${item.fixHref}` : "", fixLabel: item.fixLabel }
    })
    const html = [
      `<p>You have ${count} overdue data quality ${count === 1 ? "item" : "items"} on plans you own.</p>`,
      "<ul>",
      ...lines.map(
        (l) =>
          `<li>${escapeHtml(l.what)} <em>${escapeHtml(l.age)}</em>${
            l.href ? ` <a href="${escapeHtml(l.href)}">${escapeHtml(l.fixLabel)}</a>` : ""
          }</li>`,
      ),
      "</ul>",
      base ? `<p><a href="${escapeHtml(`${base}/data-quality/queue`)}">Open the Data quality queue</a></p>` : "",
    ].join("\n")
    const text = [
      `You have ${count} overdue data quality ${count === 1 ? "item" : "items"} on plans you own.`,
      ...lines.map((l) => `- ${l.what} (${l.age})${l.href ? ` ${l.href}` : ""}`),
    ].join("\n")
    return { to, subject: `Data quality: ${count} overdue on your plans`, html, text, count }
  })
}

type OwnerEmailIo = {
  now?: Date
  isOn?: (key: "data_quality_owner_emails" | "data_quality_queue" | "data_quality_plan_list") => Promise<boolean>
  load?: () => Promise<DataQualityItem[]>
  claimWeek?: (monday: string, recipients: string[]) => Promise<boolean>
  send?: (email: OwnerEmail) => Promise<void>
  baseUrl?: string
}

export type OwnerEmailResult = { skipped: "switch off" | "not Monday" | "nothing overdue" | "already sent" } | { sent: number; failed: number }

export async function runOwnerOverdueEmails(io: OwnerEmailIo = {}): Promise<OwnerEmailResult> {
  const isOn = io.isOn ?? ((key) => isFeatureOn(key))
  // Q521: the emails link to the plan problems list, so they need it on.
  if (!(await isOn("data_quality_owner_emails")) || !(await isOn("data_quality_queue")) || !(await isOn("data_quality_plan_list"))) return { skipped: "switch off" }
  const now = io.now ?? new Date()
  const parts = melbourneParts(now)
  if (parts.weekday !== 1) return { skipped: "not Monday" }
  const emails = buildOwnerOverdueEmails(await (io.load ?? listOpenDataQualityItems)(), now, io.baseUrl ?? process.env.APP_BASE_URL ?? "")
  if (emails.length === 0) return { skipped: "nothing overdue" }
  if (!(await (io.claimWeek ?? claimWeek)(parts.ymd, emails.map((e) => e.to)))) return { skipped: "already sent" }
  const send = io.send ?? ((e: OwnerEmail) => sendHtmlEmail({ to: e.to, subject: e.subject, html: e.html, text: e.text }))
  let sent = 0
  let failed = 0
  for (const email of emails) {
    try {
      await send(email)
      sent += 1
    } catch (err) {
      failed += 1
      console.error("[data-quality] owner email failed", { to: email.to, err })
    }
  }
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
