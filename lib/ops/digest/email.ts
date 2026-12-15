import { BRAND, EMAIL_FONT_STACK } from "@/lib/brand"
import { formatMoney } from "@/lib/format/money"
import { SUPPLIER_NOTE_AFTER_DAYS } from "@/lib/pacing/admin/unmappedDelivery"
import type { DigestBand, DigestCampaignRow } from "./banding"
import type { PacingDigestPayload } from "./buildPacingDigest"
import type {
  Cm360DriftCheck,
  DataCheckUnavailable,
  DigestDataQuality,
  DigestUnmatchedDelivery,
  LabelMapDuplicateCheck,
} from "./dataChecks"

const BAND_LABEL: Record<DigestBand, string> = {
  "at-risk": "At risk (behind / under-pacing)",
  behind: "Behind",
  on: "On track",
  ahead: "Ahead",
  "no-data": "No data",
}

const BAND_COLOUR: Record<DigestBand, string> = {
  "at-risk": BRAND.functional.coralText,
  behind: BRAND.functional.amberText,
  on: BRAND.colour.forest,
  ahead: BRAND.colour.forest,
  "no-data": BRAND.colour.muted,
}

function pctLabel(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return `${(value * 100).toFixed(1)}%`
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function renderTable(rows: DigestCampaignRow[]): string {
  if (rows.length === 0) {
    return `<p style="font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.muted};margin:8px 0;">None</p>`
  }
  const body = rows
    .map((r) => {
      return `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(r.clientName)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(r.mbaNumber)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(r.campaignName)} <span style="color:${BRAND.colour.muted};">(${escapeHtml(r.channel)})${r.ended ? " · Ended" : ""}</span></td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};" align="right">${pctLabel(r.deliveredPct)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};" align="right">${pctLabel(r.timeElapsedPct)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};" align="right">${r.daysLeft == null ? "—" : String(r.daysLeft)}</td>
      </tr>`
    })
    .join("")

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid ${BRAND.colour.line};">
    <tr style="background:${BRAND.colour.sand};">
      <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">Client</th>
      <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">MBA</th>
      <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">Campaign</th>
      <th align="right" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">% delivered</th>
      <th align="right" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">% time</th>
      <th align="right" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">Days left</th>
    </tr>
    ${body}
  </table>`
}

function renderRelabelSection(payload: PacingDigestPayload): string {
  // The ops digest always carries relabels; a follower's digest (Q320) leaves the section out.
  if (!payload.relabels) return ""
  const relabels = payload.relabels
  const events = relabels.events ?? []
  const drift = relabels.drift ?? []
  const eventRows =
    events.length === 0
      ? `<p style="font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.muted};margin:8px 0;">None</p>`
      : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid ${BRAND.colour.line};">
      <tr style="background:${BRAND.colour.sand};">
        <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">Action</th>
        <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">MBA</th>
        <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">Entity</th>
        <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">Line</th>
        <th align="left" style="padding:8px 10px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};border-bottom:1px solid ${BRAND.colour.line};">Actor</th>
      </tr>
      ${events
        .map(
          (event) => `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(event.action)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(event.mbaNumber ?? "—")}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(event.entityName ?? "—")}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(event.toLineItemId ?? "—")}</td>
        <td style="padding:8px 10px;border-bottom:1px solid ${BRAND.colour.line};font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};">${escapeHtml(event.actorEmail)}</td>
      </tr>`,
        )
        .join("")}
    </table>`
  const driftRows =
    drift.length === 0
      ? `<p style="font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.muted};margin:8px 0;">No map drift. No legacy LABEL_MAP rows.</p>`
      : `<ul style="font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};margin:8px 0;padding-left:18px;">${drift
          .map((item) => `<li>${escapeHtml(item.kind)} · ${escapeHtml(item.message)}</li>`)
          .join("")}</ul>`

  return `<tr><td style="padding:16px 24px 4px;font-family:${EMAIL_FONT_STACK};">
    <div style="font-size:15px;font-weight:700;color:${BRAND.colour.ink};">Delivery relabels · ${escapeHtml(relabels.day)}</div>
  </td></tr>
  <tr><td style="padding:4px 24px 4px;">${eventRows}</td></tr>
  <tr><td style="padding:4px 24px 12px;">${driftRows}</td></tr>`
}

const P_STYLE = `font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};margin:8px 0;`
const MUTED_P_STYLE = `font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.muted};margin:8px 0;`
const LIST_STYLE = `font-family:${EMAIL_FONT_STACK};font-size:13px;color:${BRAND.colour.ink};margin:4px 0 8px;padding-left:18px;`

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`
}

function unavailableLine(label: string, check: DataCheckUnavailable, missingHint: string): string {
  const why =
    check.reason === "missing_view"
      ? missingHint
      : check.reason === "deadline"
        ? "the checks ran out of time; see the cron log"
        : "the query failed; see the cron log"
  return `<p style="${MUTED_P_STYLE}">${escapeHtml(label)}: check not available (${escapeHtml(why)}).</p>`
}

/** B34 copy, exported for tests. */
export function cm360DriftLines(check: Cm360DriftCheck): string {
  const label = "CM360 drift (PACING_FACT vs CM360)"
  if (check.status === "unavailable") {
    return unavailableLine(label, check, "MART.VW_PACING_FACT_CM360_DRIFT does not exist yet; run the CD1 migration")
  }
  if (check.totalRows === 0) {
    return `<p style="${P_STYLE}">${label}: none. PACING_FACT matches CM360 on every placement and day.</p>`
  }
  const head = `<p style="${P_STYLE}"><strong>${label}: ${plural(check.totalRows, "row", "rows")}.</strong> ${plural(check.inWindowRows, "row is", "rows are")} inside the 14-day refresh window (the morning refresh rewrites them). ${plural(check.outOfWindowRows, "row is", "rows are")} outside it and will not fix themselves.</p>`
  if (check.outOfWindowRows === 0) return head
  const items = check.outOfWindowSample
    .map((r) => {
      const ratio = r.impressionsRatio == null ? "" : ` · impressions ratio ${r.impressionsRatio}`
      return `<li>${escapeHtml(r.dateDay)} · ${escapeHtml(r.lineItemId ?? "no line")} · ${escapeHtml(r.entityKey)} · ${escapeHtml(r.driftKind)}${escapeHtml(ratio)}</li>`
    })
    .join("")
  const more =
    check.outOfWindowRows > check.outOfWindowSample.length
      ? `<p style="${MUTED_P_STYLE}">Showing the latest ${check.outOfWindowSample.length} of ${check.outOfWindowRows.toLocaleString("en-AU")} outside the window.</p>`
      : ""
  return `${head}<ul style="${LIST_STYLE}">${items}</ul>${more}`
}

/** B34 copy, exported for tests. */
export function labelMapDuplicateLines(check: LabelMapDuplicateCheck): string {
  const label = "Label map duplicates"
  if (check.status === "unavailable") {
    return unavailableLine(label, check, "MART.LINE_ITEM_LABEL_MAP could not be read")
  }
  if (check.duplicateKeys === 0) {
    return `<p style="${P_STYLE}">${label}: none. Every channel and platform id has at most one active LINE_ITEM_LABEL_MAP row.</p>`
  }
  const items = check.sample
    .map(
      (k) =>
        `<li>${escapeHtml(k.channelKey)} · ${escapeHtml(k.platformKey)} · ${k.activeRows} active rows</li>`,
    )
    .join("")
  const more =
    check.duplicateKeys > check.sample.length
      ? `<p style="${MUTED_P_STYLE}">Showing ${check.sample.length} of ${check.duplicateKeys.toLocaleString("en-AU")}.</p>`
      : ""
  return `<p style="${P_STYLE}"><strong>${label}: ${plural(check.duplicateKeys, "key has", "keys have")} more than one active LINE_ITEM_LABEL_MAP row.</strong> The nightly refresh counts that delivery once per row (C-180).</p><ul style="${LIST_STYLE}">${items}</ul>${more}`
}

function renderDataChecksSection(payload: PacingDigestPayload): string {
  const checks = payload.dataChecks
  if (!checks) return ""
  return `<tr><td style="padding:16px 24px 4px;font-family:${EMAIL_FONT_STACK};">
    <div style="font-size:15px;font-weight:700;color:${BRAND.colour.ink};">Data checks</div>
  </td></tr>
  <tr><td style="padding:4px 24px 12px;">${cm360DriftLines(checks.cm360Drift)}${labelMapDuplicateLines(checks.labelMapDuplicates)}</td></tr>`
}

/** S5 copy. */
function unmatchedDeliveryLines(check: DigestUnmatchedDelivery): string {
  const label = "Unmatched delivery"
  if (check.status === "unavailable") {
    return unavailableLine(label, check, "the pacing facts could not be read")
  }
  const link = check.href
    ? ` <a href="${escapeHtml(check.href)}" style="color:${BRAND.colour.ink};">Open the queue</a>.`
    : ""
  if (check.entities === 0) {
    return `<p style="${P_STYLE}">${label}: none. All delivery in the last ${check.windowDays} days is on a published line.</p>`
  }
  return `<p style="${P_STYLE}"><strong>${label}: ${plural(check.entities, "platform entity", "platform entities")}, ${escapeHtml(formatMoney(check.spend))} spend in the last ${check.windowDays} days, on no published line.</strong> ${plural(check.noteDue, "has", "have")} been unmatched for ${SUPPLIER_NOTE_AFTER_DAYS} days or more with a fix only the supplier can make, and ${check.noteDue === 1 ? "has" : "have"} a supplier note ready.${link}</p>`
}

function renderUnmatchedSection(payload: PacingDigestPayload): string {
  if (!payload.unmatched) return ""
  return `<tr><td style="padding:16px 24px 4px;font-family:${EMAIL_FONT_STACK};">
    <div style="font-size:15px;font-weight:700;color:${BRAND.colour.ink};">Unmatched delivery</div>
  </td></tr>
  <tr><td style="padding:4px 24px 12px;">${unmatchedDeliveryLines(payload.unmatched)}</td></tr>`
}

/** S17 copy. Overdue counts only (decision S17 A: Luke sees what is overdue; owners work the screen). */
function dataQualityLines(check: DigestDataQuality): string {
  const label = "Data quality queue"
  if (check.status === "unavailable") {
    return unavailableLine(label, check, "the queue could not be read")
  }
  const link = check.href
    ? ` <a href="${escapeHtml(check.href)}" style="color:${BRAND.colour.ink};">Open the queue</a>.`
    : ""
  if (check.overdue === 0) {
    return `<p style="${P_STYLE}">${label}: nothing overdue.${link}</p>`
  }
  const owners = check.owners
    .filter((o) => o.overdue > 0)
    .map((o) => `<li>${escapeHtml(o.ownerName ?? o.ownerEmail ?? "Unassigned")} · ${o.overdue.toLocaleString("en-AU")} overdue</li>`)
    .join("")
  return `<p style="${P_STYLE}"><strong>${label}: ${plural(check.overdue, "overdue item", "overdue items")} (open more than ${check.overdueAfterDays} days).</strong>${link}</p><ul style="${LIST_STYLE}">${owners}</ul>`
}

function renderDataQualitySection(payload: PacingDigestPayload): string {
  if (!payload.dataQuality) return ""
  return `<tr><td style="padding:16px 24px 4px;font-family:${EMAIL_FONT_STACK};">
    <div style="font-size:15px;font-weight:700;color:${BRAND.colour.ink};">Data quality</div>
  </td></tr>
  <tr><td style="padding:4px 24px 12px;">${dataQualityLines(payload.dataQuality)}</td></tr>`
}

function section(band: DigestBand, rows: DigestCampaignRow[]): string {
  const colour = BAND_COLOUR[band]
  return `<tr><td style="padding:16px 24px 4px;font-family:${EMAIL_FONT_STACK};">
    <div style="font-size:15px;font-weight:700;color:${colour};">${escapeHtml(BAND_LABEL[band])} · ${rows.length}</div>
  </td></tr>
  <tr><td style="padding:4px 24px 12px;">${renderTable(rows)}</td></tr>`
}

export function buildPacingDigestSubject(payload: PacingDigestPayload): string {
  const { atRisk, on, ahead, total } = payload.counts
  return `Pacing digest — ${atRisk} at risk, ${on} on track, ${ahead} ahead (${total} live)`
}

/**
 * Inline-CSS HTML email. Structure loosely follows docs/sendgrid/pacing-template.md
 * (header counts → priority list → grouped tables) without requiring a dynamic template.
 */
export function buildPacingDigestEmailHtml(payload: PacingDigestPayload): string {
  const { groups, counts, asOfDate, builtAt } = payload
  const countedTo = payload.countToDate ? ` · counted to ${escapeHtml(payload.countToDate)}` : ""

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BRAND.colour.sand};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.colour.sand};padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="720" cellpadding="0" cellspacing="0" style="max-width:720px;width:100%;background:${BRAND.colour.white};border:1px solid ${BRAND.colour.line};border-radius:8px;overflow:hidden;">
        <tr><td style="background:${BRAND.colour.ink};padding:16px 24px;font-family:${EMAIL_FONT_STACK};">
          <div style="font-size:16px;font-weight:700;color:${BRAND.colour.white};">Assembled Media</div>
        </td></tr>
        <tr><td style="padding:20px 24px 8px;font-family:${EMAIL_FONT_STACK};">
          <div style="font-size:20px;font-weight:700;color:${BRAND.colour.ink};">AssembledView pacing digest</div>
          <div style="font-size:13px;color:${BRAND.colour.muted};margin-top:4px;">As of ${escapeHtml(asOfDate)} (Melbourne)${countedTo} · built ${escapeHtml(builtAt)}</div>
          <div style="font-size:13px;color:${BRAND.colour.muted};margin-top:8px;">
            <span style="display:inline-block;padding:4px 8px;margin-right:6px;background:${BRAND.derived.sandTint};color:${BRAND.functional.coralText};border-radius:999px;font-size:12px;font-weight:700;">${counts.atRisk} at risk</span>
            <span style="display:inline-block;padding:4px 8px;margin-right:6px;background:${BRAND.derived.sandTint};color:${BRAND.colour.forest};border-radius:999px;font-size:12px;font-weight:700;">${counts.on} on track</span>
            <span style="display:inline-block;padding:4px 8px;margin-right:6px;background:${BRAND.derived.sandTint};color:${BRAND.colour.forest};border-radius:999px;font-size:12px;font-weight:700;">${counts.ahead} ahead</span>
            <span style="display:inline-block;padding:4px 8px;background:${BRAND.colour.sand};color:${BRAND.colour.muted};border-radius:999px;font-size:12px;font-weight:700;">${counts.noData} no data</span>
          </div>
        </td></tr>
        ${section("at-risk", groups["at-risk"])}
        ${section("on", groups.on)}
        ${section("ahead", groups.ahead)}
        ${section("no-data", groups["no-data"])}
        ${renderRelabelSection(payload)}
        ${renderDataChecksSection(payload)}${renderUnmatchedSection(payload)}${renderDataQualitySection(payload)}
        <tr><td style="padding:0 24px 8px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};">
          Ad-serving: delivered % is deliverable progress (impressions/clicks vs plan); no spend pacing.
        </td></tr>
        <tr><td style="padding:0 24px 20px;font-family:${EMAIL_FONT_STACK};font-size:11px;color:${BRAND.colour.muted};">
          Internal ops email · bands from existing computeStatus / lineItemStatus (not 110/90/75 invent) · AssembledView cron
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}
