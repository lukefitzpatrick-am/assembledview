/**
 * S3 batch 7a (UX finding 4): both plan pages head all four steps.
 *
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it } from "vitest"

import { PLAN_CAMPAIGN_STEPS, PlanStepHeading } from "../planFormChrome"

describe("PlanStepHeading", () => {
  it("names the step from PLAN_CAMPAIGN_STEPS, as a level 2 heading", () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement("div")
    const root = createRoot(host)
    act(() => root.render(<PlanStepHeading step="mba-billing" description="Why" />))
    expect(host.querySelector("h2")!.textContent).toBe("MBA & billing")
    expect(host.textContent).toContain("Step 03")
    act(() => root.unmount())
  })

  it("both pages head every step", () => {
    for (const rel of ["app/mediaplans/create/page.tsx", "app/mediaplans/mba/[mba_number]/edit/page.tsx"]) {
      const src = readFileSync(join(process.cwd(), rel), "utf8")
      // S3 A2: a shared section owns its heading; the page renders the section.
      const shared: Record<string, string> = {
        "campaign-setup": "PlanCampaignSetup",
        "channel-allocation": "PlanChannelPicker",
        "mba-billing": "PlanMbaBillingStep",
        "review-export": "PlanReviewStep",
      }
      for (const step of PLAN_CAMPAIGN_STEPS) {
        const component = shared[step.id]
        const owner = component
          ? readFileSync(join(process.cwd(), `app/mediaplans/_form/${component}.tsx`), "utf8")
          : src
        expect(owner, `${rel} ${step.id}`).toContain(`<PlanStepHeading step="${step.id}"`)
        if (component) expect(src, `${rel} ${component}`).toContain(`<${component}`)
      }
    }
  })
})
