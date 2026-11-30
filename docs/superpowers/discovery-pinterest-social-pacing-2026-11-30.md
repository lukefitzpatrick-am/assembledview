# PIN2: Pinterest as a social pacing platform in the app

Status: built (steps 1 to 3, 30 Nov 2026). Step 3 skipped `lib/specs/library.ts` (vendored spec library has no Pinterest sheet) and conversions (no columns).
Date: 30 Nov 2026
Confidence: 85% (mirrors Reddit, which shipped the same shape; under 90% only because the reports and KPI files have not been read line by line)

## Where it stands

- Fivetran Pinterest Ads synced on 30 Nov into `ASSEMBLEDVIEW.PINTEREST_ADS` (daily). SML001SM3 has three ad groups (`Brand-NSW|QLD|VIC-KW-SML001SM3`), 10 to 30 Nov, $2,843.28, 208,444 paid impressions. The names end in the line id, so no relabel is needed.
- PIN1 (commit 7a92734, authored, not applied) adds `MART.VW_PACING_PINTEREST`, puts it in `TSK_REFRESH_SOCIAL_PACING_FACT`, and backfills from 1 Nov. After PIN1, `SOCIAL_PACING_FACT` holds `Social - Pinterest` rows.
- The app ignores them today. `classifySocialPacingPlatform` returns null for a Pinterest plan line, so the line sits in Awaiting delivery, and the bulk pacing reader drops channels outside `ALLOWED_CHANNELS`.

## Option chosen: copy the Reddit path

Reddit added a platform to the shared social adapter without a new route (BLAST-RADIUS `buildSocialRedditSection` row). Pinterest takes the same path: `SocialPlatform` gains `"pinterest"`, warehouse channel `Social - Pinterest`, snapshot group `social_pinterest`, delivery family `social-pinterest`.

The other option was a generic "any social channel" reader. Rejected: every switch in these files is exhaustive on the platform union, so a generic path would touch the same files and lose the type checks.

## Build, in three commits

1. **Pacing core.** Files: `lib/pacing/social/types.ts`, `classifySocialPacingPlatform.ts` (`\bpinterest\b`, fallback `PIN|PINTEREST`), `lib/pacing/social-channels.ts`, `lib/snowflake/pacing-service.ts` (CASE plus `ALLOWED_CHANNELS`), `lib/snowflake/pacing-fact.ts`, `lib/pacing/social/fetchSocialPacingCampaignRows.ts`, `lib/pacing/portfolio/assembleCampaignPacingRows.ts` (label "Social · Pinterest"), `lib/pacing/relabel/shared/{types,relabelPageUrl}.ts`, `components/pacing-social/LineItemPacingTable.tsx`. Result: `/pacing/social` shows SML001SM3 against plan.
2. **Campaign delivery dashboard.** Files: `socialPinterestAdapter.ts` (new, on `socialAdapterShared`), `partitionPinterestDeliveryLines.ts` (new, same rule as Reddit), `channels/types.ts`, `getChannelIcon.ts`, `channelMediaTypeColour.ts`, `shouldShowChannelAggregate.ts`, `DeliveryDataProvider.tsx`, `CampaignDeliverySection.tsx`, `lib/delivery/{channelCoverage,deliveryState,deliveredTotals,loadDeliverySnapshot}.ts`, `lib/spend/channelExpectedToDate.ts`. Result: a Social Pinterest container on the client dashboard.
3. **Reports, KPI, web report, conversions.** Files: `lib/webReport/socialAds.ts`, `lib/delivery/conversions/rules.ts` (none: Pinterest has no conversion columns yet), `lib/kpi/{kpiBandTargets,kpiReview}.ts`, `lib/campaign-read/kpiRead.ts`, `lib/reports/campaignReport/*`, `lib/specs/library.ts`. Can wait.

Tests: `npm run test:social-delivery`, `lib/pacing/social`, `lib/delivery`, `lib/snowflake`, plus typecheck and lint on each commit. Luke smokes the dashboard by hand.

## Not in scope

- `VW_PLATFORM_SPEND_LINE_MONTH` (Fixed cost margin) reads Meta, TikTok and Reddit. Adding Pinterest is a separate Snowflake change.
- Reach and frequency (C-134).
- Conversions: the connector landed no conversion columns. Turn on conversion reporting in Fivetran first if they are wanted.

## What would raise confidence

Reading the step 3 files line by line before building them.
