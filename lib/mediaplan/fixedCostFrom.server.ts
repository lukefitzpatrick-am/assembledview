/**
 * Server half of fixed cost from a date (B23) on the save route: the gate.
 * Rules live in `lib/mediaplan/fixedCostFrom.ts`.
 */
import "server-only"

import {
  fixedCostFromGateResult,
  type FixedCostFromGateResult,
} from "@/lib/mediaplan/fixedCostFrom"

/** A draft: no check. */
export async function fixedCostFromGateForSave(
  mode: "draft" | "new_version" | "publish",
  lineItems: Parameters<typeof fixedCostFromGateResult>[1],
): Promise<FixedCostFromGateResult> {
  if (mode === "draft") return { reject: false }
  return fixedCostFromGateResult(mode, lineItems, true)
}
