"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { clientFeatureOn } from "@/lib/features/client";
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
        {clientFeatureOn("unmapped_delivery") ? (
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
        ) : (
          <p className="text-sm">
            Unmatched CM360 placements are on{" "}
            <Link
              href={relabelsHref({ tab: "unmapped" })}
              className="underline underline-offset-4"
            >
              Relabels, Unmapped
            </Link>
            .
          </p>
        )}
      </Section>
      <OrphansClient />
    </div>
  );
}
