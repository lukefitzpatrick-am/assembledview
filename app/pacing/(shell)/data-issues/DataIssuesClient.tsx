"use client";

import { useRouter } from "next/navigation";
import { Section } from "@/components/layout/Section";
import { UnmappedDeliveryTab } from "@/components/pacing/relabel/UnmappedDeliveryTab";
import { relabelsHref } from "@/lib/pacing/relabel/shared/relabelPageUrl";
import { OrphansClient } from "./OrphansClient";

/**
 * Q156: delivery that does not reach a line, in one place. Unmatched delivery
 * (all warehouse channels) first, then search orphans. Relabel opens
 * Relabels > New relabel pre-filled, as it does from Relabels > Unmapped.
 */
export function DataIssuesClient() {
  const router = useRouter();
  return (
    <div className="space-y-8">
      <Section title="Delivery not on a line">
        <UnmappedDeliveryTab
          mbaFilter=""
          onRelabel={(row) =>
            router.push(
              relabelsHref({
                tab: "new",
                channel: row.channel,
                entity: row.platformEntityId,
                mba: row.suggestion.mba,
                line:
                  row.suggestion.kind === "relabel"
                    ? row.suggestion.lineItemId
                    : null,
              }),
            )
          }
        />
      </Section>
      <OrphansClient />
    </div>
  );
}
