"use client"

import { useEffect, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ErrorState, LoadingState } from "@/components/ui/states"
import { clientFeatureOn } from "@/lib/features/client"
import type { MetaFindingKind, MetaSettingsCheckResponse } from "@/lib/meta/settingsCheck"

const KIND_LABEL: Record<MetaFindingKind, string> = {
  currency: "Currency",
  enhancements_on: "Enhancements on",
  placements: "Placements",
  advantage_audience: "Advantage audience",
  location_travel: "Location",
  attribution_mixed: "Attribution",
  no_line_id: "No line id",
  no_utm: "No UTMs",
}
const LEVEL_LABEL = { account: "Account", campaign: "Campaign", ad_set: "Ad set", ad: "Ad" } as const

/**
 * Meta ad builder phase 0 (switch meta_settings_check): on the plan's trafficking
 * page, a live read-only check of the plan's Meta items against Assembled defaults.
 * Reads Meta only when pressed (Meta rate limits each account).
 */
export function MetaSettingsCheckPanel({ mbaNumber }: { mbaNumber: string }) {
  const [data, setData] = useState<MetaSettingsCheckResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [configured, setConfigured] = useState(false)
  const switchOn = clientFeatureOn("meta_settings_check")

  // Shown only once the server has the Meta token; the probe makes no Meta call.
  useEffect(() => {
    if (!switchOn) return
    fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/meta-settings-check?probe=1`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { configured?: boolean } | null) => setConfigured(b?.configured === true))
      .catch(() => setConfigured(false))
  }, [mbaNumber, switchOn])

  if (!switchOn || !configured) return null

  async function run() {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch(`/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}/meta-settings-check`, {
        credentials: "include",
      })
      const body = (await r.json().catch(() => ({}))) as MetaSettingsCheckResponse & { error?: string; missing?: unknown }
      if (r.status === 503 && body.error === "not_configured") {
        throw new Error("The Meta connection is not set up yet: the server needs META_SYSTEM_USER_TOKEN.")
      }
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      setData(body)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Card data-meta-settings-check="">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Meta settings check</CardTitle>
            <CardDescription>
              Reads this plan&apos;s campaigns, ad sets and ads from Meta (names carrying {mbaNumber}) and lists settings that
              differ from Assembled defaults. Read only: nothing is changed in Meta.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" onClick={() => void run()} disabled={loading} aria-busy={loading}>
            {data ? "Check again" : "Check Meta now"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <ErrorState title="Could not check Meta" message={error} onRetry={() => void run()} />
        ) : loading ? (
          <LoadingState rows={2} />
        ) : !data ? null : data.missing === "client" ? (
          <p className="text-sm text-muted-foreground">This plan has no client set, so there is no Meta ad account to read.</p>
        ) : data.missing === "meta_account" ? (
          <p className="text-sm text-muted-foreground">
            The client has no active Meta ad account. Add one under the client&apos;s Platform accounts (Meta ads).
          </p>
        ) : (
          data.accounts.map((acc) =>
            !acc.ok ? (
              <p key={acc.accountRef} className="text-sm">
                <span className="font-mono">act_{acc.accountRef}</span>: could not read. {acc.error}
              </p>
            ) : (
              <div key={acc.accountRef} className="space-y-2">
                <p className="text-sm">
                  <span className="font-medium">{acc.result.account.name || `act_${acc.accountRef}`}</span>{" "}
                  <span className="text-muted-foreground">
                    ({acc.result.account.currency ?? "currency unknown"}): {acc.result.counts.campaigns} campaigns,{" "}
                    {acc.result.counts.adSets} ad sets, {acc.result.counts.ads} ads for this plan.
                  </span>
                </p>
                {acc.result.truncated ? (
                  <p className="text-sm text-muted-foreground">
                    Meta returned more items than one check reads (2,000 per list), so some may not be checked.
                  </p>
                ) : null}
                {acc.result.counts.campaigns + acc.result.counts.adSets === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing in this account carries {mbaNumber} in its name.</p>
                ) : acc.result.findings.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Everything checked matches Assembled defaults.</p>
                ) : (
                  <div className="overflow-auto rounded-card border border-border">
                    <table className="w-full text-xs" aria-label={`Meta settings to check for ${mbaNumber}`}>
                      <thead className="bg-muted/40">
                        <tr className="text-left">
                          <th scope="col" className="p-2">Check</th>
                          <th scope="col" className="p-2">Level</th>
                          <th scope="col" className="p-2">Name</th>
                          <th scope="col" className="p-2">What Meta has</th>
                        </tr>
                      </thead>
                      <tbody>
                        {acc.result.findings.map((f) => (
                          <tr key={`${f.kind}|${f.id}`} className="border-t border-border align-top">
                            <td className="p-2">
                              <Badge variant="warning">{KIND_LABEL[f.kind]}</Badge>
                            </td>
                            <td className="p-2">{LEVEL_LABEL[f.level]}</td>
                            <td className="p-2 font-mono break-all">{f.name}</td>
                            <td className="p-2">{f.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ),
          )
        )}
        {data ? (
          <p className="text-xs text-muted-foreground">
            Checked {new Date(data.checkedAt).toLocaleString("en-AU")}. Enhancements only show when Meta reports them as
            switched on; one Meta has not reported may still be on by default.
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
