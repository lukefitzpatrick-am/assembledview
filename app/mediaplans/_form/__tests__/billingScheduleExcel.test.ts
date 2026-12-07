import assert from "node:assert/strict"
import test from "node:test"

import { buildPlanBillingScheduleExcel } from "../billingScheduleExcel"
import { PLAN_CHANNEL_KEYS } from "../planChannels"

const channels = Object.fromEntries(PLAN_CHANNEL_KEYS.map((k) => [k, { mediaLineItems: [] }])) as any

test("a plan with no MBA number yet downloads as Draft, and the workbook builds", async () => {
  const out = await buildPlanBillingScheduleExcel({
    months: [{ monthYear: "August 2026", mediaTotal: "$0.00", feeTotal: "$0.00", totalAmount: "$0.00", adservingTechFees: "$0.00", production: "$0.00", mediaCosts: {} } as any],
    channels,
    isChannelOn: () => false,
    client: "Acme",
    brand: "",
    campaignName: "",
    mbaNumber: "",
    planVersion: "1",
    start: new Date(2026, 7, 1),
    end: null,
  })
  assert.match(out.fileName, /^BillingSchedule_Acme_Draft_\d{8}\.xlsx$/)
  assert.ok(out.blob.size > 0)
})
