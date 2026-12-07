# Naming master file vs the app

Status: built as NR7. Luke said yes to all recommended (8 Dec, Q110-117).

The team's manual file, "Digital Naming Conventions - MASTER FILE.xlsx", is the file planners use today.
Luke confirmed (8 Dec) that the app's naming should follow it so people can use the app instead.
The app's templates (`lib/naming/templates.ts`) were first built from this file in July; this page
lists where they still differ. Confidence in the reading of the file: 95% (formulas read cell by cell).

## Agree

- **Input:** brand, campaign, MBA, month start, then per line publisher, media type, creative name, targeting.
- **CM360 campaign:** brand-campaign-mba-month. The file keeps capitals as typed; the app lower-cases (Q115).
- **DV360 campaign:** brand-campaign-mba-month-programmatic. Same.
- **YouTube campaign:** brand-campaign-mba-month-youtube. Same.
- **DV360 and YouTube line item:** brand-campaign-media type-targeting-variable. Same, apart from the line id (below).
- **Social campaign:** platform code-client-campaign-timing (FY24Q1)-objective-custom. Same shape.
- **Social ad set:** campaign name-geo-targeting-custom. Same, apart from the line id.
- **Separator** "-" and lower case everywhere except the CM360 campaign.

## Differ

| Where | Master file | App today | Question |
|---|---|---|---|
| Every pacing level (CM360 placement, DV360/YouTube line item, Social ad set) | no line id | line id last | none: the app keeps it, delivery matching depends on it (INVARIANTS, naming law) |
| Social platforms | one Social sheet, platform code first (FBIG, PI, TT, LI, TW, SC) | one Social tab, codes fbig, fb, ig only | 110, 111 |
| CM360 package | brand-campaign-month-publisher-media type-targeting-**creative** | no creative | 112 |
| CM360 placement | brand-campaign-publisher-media type-size-targeting-**creative** | no creative, line id last | 112 |
| DV360/YouTube insertion order | brand-campaign-media type-**creative**-variable | no creative | 112 |
| CM360 ad | brand-campaign-publisher-creative-size | adds targeting before creative | 113 |
| DV360/YouTube monthly budget IOs | IO name-jan … IO name-dec | not offered | 114 |
| CM360 campaign capitals | kept as typed | lower case | 115 |
| Social ad | ad type-content-date (video-test-12042023) | creative name-format-custom | 116 |
| Social lists | objectives Awareness, Video Views, Traffic, Engagement, Leads, Conversions, App Install; ad types Image, Video, Collection, Carousel, Instant Experience, Lead Gen; targeting Interest, Demo, Custom | objectives awareness, traffic, engagement, leads, conversions, sales, app_promotion; formats static, video, carousel, story, reel | 117 |
| YouTube ad group | brand-campaign-media type-targeting-variable | ad is IO name-token, no ad group level | 114 note |
| Search, Native | empty sheets | app has its own (Search ad group ends with the line id) | none |
| Reddit | not in the file | Reddit lines are on the plan | 111 |

## Built (unambiguous)

- The Social campaign's platform code list now has the file's codes: fbig, fb, ig, pi, tt, li, tw, sc.

## Luke's answers (8 Dec, all as recommended), built in NR7

- 110 one Social tab, one campaign per platform code, the code filled in from the line.
- 111 Reddit is rd.
- 112 no creative name in CM360 package/placement or DV360/YouTube IO names (app unchanged).
- 113 CM360 ad: brand-campaign-publisher-creative-size (targeting dropped).
- 114 DV360 and YouTube budget insertion orders (IO name-month, all twelve months) and a YouTube ad group level.
- 115 CM360 campaign stays lower case (app unchanged).
- 116 Social ad: ad type-content-date.
- 117 objectives: the file's list plus sales; ad types: the file's list plus story and reel.

Separate per-platform social tabs were dropped (the held diff is superseded).
