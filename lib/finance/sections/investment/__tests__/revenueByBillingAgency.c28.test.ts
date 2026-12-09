/**
 * C-28 (3), Luke 7 Dec 2026 (Q102c, Q120, Q121): agency revenue split by
 * billing agency. A line's fee goes to its publisher's agency; a retainer and
 * a fee with no line detail go to Assembled Media. The split adds up to the
 * unsplit figures.
 */
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { aggregateInvestmentCut, type InvestmentCutFact } from "@/lib/finance/sections/investment/cutAggregate"
import { attachAgencyEconomicsMeasures } from "@/lib/finance/sections/investment/agencyEconomicsAttach"
import type { InvestmentCutNormalized, InvestmentCutRow } from "@/lib/finance/sections/investment/cutTypes"

function q(dimensions: InvestmentCutNormalized["dimensions"]): InvestmentCutNormalized {
  return {
    fy: 2026,
    from: "2026-07",
    to: "2026-12",
    basis: "billing",
    dimensions,
    measures: ["fee_cents", "billable_cents", "retainer_cents", "revenue_cents", "margin_pct"],
    filters: {
      clients: [],
      channels: [],
      channelGroups: [],
      publishers: [],
      buyTypes: [],
      markets: [],
      billingAgency: [],
      search: "",
    },
  }
}

function fact(over: Partial<InvestmentCutFact>): InvestmentCutFact {
  return {
    amountCents: 0,
    component: "fee",
    basis: "billing",
    month: "2026-08-01",
    fy: 2026,
    clientId: 1,
    clientName: "Acme",
    campaignName: "Spring",
    mbaNumber: "acme001",
    lineItemId: "acme001dd1",
    channel: "digi_display",
    publisherIdentity: "Nine",
    publisherBillingAgencyRaw: "Assembled Media",
    buyType: "cpm",
    market: null,
    clientPaysForMedia: false,
    ...over,
  }
}

const FACTS: InvestmentCutFact[] = [
  fact({ component: "media", amountCents: 10_000_00 }),
  fact({ amountCents: 1_000_00 }),
  fact({ component: "media", amountCents: 5_000_00, lineItemId: "acme001ra1", publisherIdentity: "Southern Cross", publisherBillingAgencyRaw: "Advertising Associates" }),
  fact({ amountCents: 400_00, lineItemId: "acme001ra1", publisherIdentity: "Southern Cross", publisherBillingAgencyRaw: "Advertising Associates" }),
  // A fee with no line detail (older plan): no publisher.
  fact({ amountCents: 250_00, lineItemId: "__service__fee", publisherIdentity: null, publisherBillingAgencyRaw: null, channel: null }),
  // Beta bills only through Advertising Associates.
  fact({ clientId: 2, clientName: "Beta", mbaNumber: "beta001", component: "media", amountCents: 2_000_00, lineItemId: "beta001ra1", publisherBillingAgencyRaw: "Advertising Associates" }),
  fact({ clientId: 2, clientName: "Beta", mbaNumber: "beta001", amountCents: 100_00, lineItemId: "beta001ra1", publisherBillingAgencyRaw: "Advertising Associates" }),
]

/** $1,000 a month for each client, over the six months in range. */
const loadRetainers = async () =>
  new Map([
    ["acme", { displayName: "Acme", centsForMonth: () => 1_000_00, rangeCents: 6_000_00 }],
    ["beta", { displayName: "Beta", centsForMonth: () => 1_000_00, rangeCents: 6_000_00 }],
  ])

async function cut(dimensions: InvestmentCutNormalized["dimensions"]) {
  const query = q(dimensions)
  const agg = aggregateInvestmentCut(FACTS, query)
  return attachAgencyEconomicsMeasures(query, agg.rows, agg.totals, loadRetainers)
}

const find = (rows: InvestmentCutRow[], client: string, agency: string) =>
  rows.find((r) => r.dims.client === client && r.dims.billingAgency === agency)

describe("C-28 (3) revenue by billing agency", () => {
  it("a fee with no line detail is Assembled Media in the billingAgency dim", () => {
    const agg = aggregateInvestmentCut(FACTS, q(["billingAgency"]))
    assert.deepEqual(agg.rows.map((r) => r.dims.billingAgency).sort(), ["AA", "AM"])
  })

  it("fees go to the line's agency; the retainer goes to Assembled Media only", async () => {
    const { rows } = await cut(["client", "billingAgency"])
    const acmeAm = find(rows, "Acme", "AM")!
    const acmeAa = find(rows, "Acme", "AA")!
    assert.equal(acmeAm.measures.fee_cents, 1_250_00)
    assert.equal(acmeAm.measures.retainer_cents, 6_000_00)
    assert.equal(acmeAm.measures.revenue_cents, 7_250_00)
    assert.equal(acmeAa.measures.fee_cents, 400_00)
    assert.equal(acmeAa.measures.retainer_cents, 0)
    assert.equal(acmeAa.measures.revenue_cents, 400_00)
  })

  it("a client with only Advertising Associates rows gets its retainer on a new Assembled Media row", async () => {
    const { rows } = await cut(["client", "billingAgency"])
    assert.equal(find(rows, "Beta", "AA")!.measures.retainer_cents, 0)
    const betaAm = find(rows, "Beta", "AM")!
    assert.equal(betaAm.measures.retainer_cents, 6_000_00)
    assert.equal(betaAm.measures.revenue_cents, 6_000_00)
  })

  it("the split adds up to the unsplit client cut, to the cent", async () => {
    const split = await cut(["client", "billingAgency"])
    const whole = await cut(["client"])
    for (const client of ["Acme", "Beta"]) {
      const sum = (m: "fee_cents" | "retainer_cents" | "revenue_cents") =>
        split.rows.filter((r) => r.dims.client === client).reduce((s, r) => s + (r.measures[m] ?? 0), 0)
      const one = whole.rows.find((r) => r.dims.client === client)!
      assert.equal(sum("fee_cents"), one.measures.fee_cents, client)
      assert.equal(sum("retainer_cents"), one.measures.retainer_cents, client)
      assert.equal(sum("revenue_cents"), one.measures.revenue_cents, client)
    }
    assert.equal(split.totals.revenue_cents, whole.totals.revenue_cents)
  })
})
