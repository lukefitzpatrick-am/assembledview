import "server-only"

import { listOpenDataQualityItems } from "@/lib/dataQuality/items.server"
import { isFeatureOn } from "@/lib/features/server"
import { loadDigestDataQualitySection, type DigestDataQuality } from "./dataChecks"

/** S17: open Data quality items by owner with live wiring (switch `data_quality_plan_list`, Postgres). */
export function loadDigestDataQuality(now: Date): Promise<DigestDataQuality | null> {
  const base = (process.env.APP_BASE_URL ?? "").trim().replace(/\/$/, "")
  return loadDigestDataQualitySection({
    // Q521: the section points at the plan problems list, so it shows only with that list on.
    isOn: () => isFeatureOn("data_quality_plan_list"),
    load: () => listOpenDataQualityItems(),
    now,
    // An email needs an absolute link: none when APP_BASE_URL is not set.
    href: base ? `${base}/data-quality/queue` : "",
  })
}
