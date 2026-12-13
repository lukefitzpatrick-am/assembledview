# Build Meta ads in AssembledView: full plan

Status: APPROVED by Luke 14 Dec 2026 (answers to 300 to 313 in section 12). Phase 0 is being built. Nothing created or changed in Meta, Canva, SharePoint or Teams.
Date: 14 December 2026 (Sydney)
Mocks: `meta-ad-builder-mock.html` and the six `mock-*.png` pictures in this folder (Krusty Krab demo data only).
Questions for Luke: section 12, numbered 300 to 313, each with a recommended answer.

---

## 1. The short version

- Yes, this can be done. The Meta Marketing API can create campaigns, ad sets, creatives and ads, upload images and videos, set every Advantage+ creative enhancement on or off one by one, and show a preview. It is the same API the big bulk tools use. (Confidence 90%.)
- The real win is not speed alone. It is **control**. Today every ad is set by hand in Ads Manager, and Meta switches things back on. When AV builds the ads, every setting is written down, pushed the same way every time, then **read back from Meta and checked**. Anything Meta changed is flagged in red.
- It ties to what AV already has. Ad set names come from the plan line and end in the line id, so pacing and dashboards work from day one. Creative comes from the campaign's "12. Creative" folder in Teams. Copy comes from AVA using the Assembled Meta copy rules. Pushes go to the admin audit log.
- Everything is created **paused**. Going live is a separate press, after the preview. Any team member can push and go live (Luke, 303). AV records who pressed it.
- The first small step (phase 0) writes nothing to Meta. It is a **settings check**: AV reads each live Meta campaign for a plan and lists every hidden setting that is on. That alone saves the team time, and it earns the API history Meta asks for before it lifts our rate limits.

What I found in the real accounts this morning (Curatif, read only) shows why this matters. Section 3 has the detail.

---

## 2. What AJ and the team have said (Teams, email, Fireflies)

I searched your Teams chats with Alex James (AJ), his group chats you are in, his emails, and Fireflies meetings he attended, from July to today. Nothing was changed. Here is what bears on this work.

**Auto settings that come back by themselves (your 1:1 chat with AJ, 9 Oct 2026).**
You wrote that Ads Manager made you turn off auto optimisations, pick a reason for opting out, "and then sneakily auto applying it again anyway", and that after you pressed publish "it just decided to add shit back in". AJ replied "They also auto apply on duplication", "Watch out for related media too it will try and put other creatives in the ads" and "Dilutes reporting and can run the wrong message if you don't watch out". You also noted it would "allow spending on excluded placements".

**Ads Manager has become slow (team group chat, 9 Oct).**
AJ: "it genuinely takes three times as long as it used to to set up a campaign too just by the sheer platform slow down all the ai image and video generation causes".

**Placement controls are going (team group chat, 19 Oct).**
AJ: "Soon we will no longer be able to exclude placements at an adset level ... we wont have the option to only run in specific platforms or exclude things like audience network." Public reports since August 2026 say the same for Sales and Leads ad sets, still rolling out (section 7).

**Naming has to be right or the dashboard breaks (your 1:1 chat, 19 Oct; Patch chat, Nov).**
AJ said the AV roll out missed that "if the dashboard doesn't work Luke needs to fix it ... but only AFTER they have done their bit to ensure the naming convention/media plan/platforms align". He also raised "Curatif TikTok spend not pulling through to dashboard" and Simmone Logue naming in the Patch chat. If AV writes the names, this class of problem goes away for Meta.

**Canva and creative resizing (Revel scope chat 1 Dec; your 1:1 chat 26 Nov and 7 Dec).**
AJ priced a "tool to help us with resizing creative, editing" into the Revel organic social scope, said "i also thought the canva one was interesting, like how much can we get done with an existing tool", shared a Canva link with you on 26 Nov, and on 7 Dec asked "can i connect canva to claude to have a mess around".

**Creative volume (your 1:1 chat, 9 Oct).**
You shared "how many static creative variations they provided to us". Many variations is where hand building hurts most.

**Meetings (Fireflies).**
- Profit Forecast and Resourcing Review (27 Oct, AJ organiser): actions to "Review search and social implementation processes", "Complete implementation training" and "Separate implementation and BAU responsibilities", with Clay and Josh to "absorb implementation and administrative work". A builder that juniors can run safely fits this.
- HARTMANN and MoliCare meetings (Oct to Dec): Meta tracking disrupted, health data limits, the pixel now treated as a traffic pixel. This is a pitfall for any automated conversion set up (section 7).
- PGA stand up (16 Nov): many creative swaps and replacement messaging on short notice.
- Meta badged partner (AJ, 14 Nov): Assembled Media is now a Meta badged partner. That should help with the app review and with a Meta contact when the API misbehaves.

I did not find a chat where AJ asks for an API builder by name. The pain points above are what the plan answers.

---

## 3. How the real accounts are set up today (read only, Curatif, last 30 days)

Account "Curatif" (AUD). Live structure:
- Campaigns: `FBIG-Curatif-ADV+-FY27Q1-Conversions`, `FBIG-Curatif-AlwaysOn_Consideration-FY27Q1-Traffic`.
- Ad sets: `Prospecting-AU-ADV+-curatif004SM1`, `Retargeting-AU-ADV+-curatif004SM1`, `Consideration-AU-ADV+-curatif004SM1`. The line id is last, as the naming rules want.
- Ads: `Image-MangoMarg_V1-111226`, `Video-DelightMum-091126`, and one called `Image-Keg_V2-091226 – Copy`.
- The same picture is uploaded as a **separate creative for every ad set**. Two images across three ad sets means six creatives built by hand.

What the settings show:
- **Creative enhancements differ ad to ad in the same campaign.** Mango Margarita has "Adjust brightness and contrast", "Enhance CTA", relevant comments, recomposition and destination blurbs on. Keg has "Product extensions", "Reveal details over time", relevant comments, recomposition and blurbs on. The video has only relevant comments on. Nobody would choose that on purpose. It is what happens when each ad is clicked through by hand.
- **Placements:** every ad set delivers on Facebook, Instagram, Audience Network, Messenger, Threads, and two on WhatsApp too.
- **Attribution differs across ad sets doing the same job:** 7 day click plus 1 day view, 7 day click only, 1 day click, and one with engaged view added.
- **Advantage audience** is on for the Consideration ad set and off for the others.
- **Location** is "home and recent" on some ad sets and "home, recent and frequently in" on others.
- **UTMs** are consistent (`utm_source=facebook&utm_medium=cpc&utm_campaign={{campaign.name}}&utm_content={{ad.name}}`). Good. AV should keep this.

None of this is wrong in itself. The point is that nobody can see it without opening every ad, and no two ads were set the same way. That is the problem the builder solves.

---

## 4. What the builder does, step by step

The builder lives on the plan, next to the trafficking page, as a new "Meta ads" tab. It is staff only.

1. **Start from the plan.** Pick a published plan version. AV lists its Social lines on Meta (FBIG). **The structure is a human strategy choice (Luke, 305).** One plan line can become one or several campaigns, and each campaign one or several ad sets. The person adds campaigns and ad sets and ties each ad set to a plan line with a "Plan line" picker. AV suggests a start (one campaign per objective, one ad set per line) that the person can split. Every ad set must point at exactly one plan line, so its name ends in that line id and pacing still adds up per line. A line's ad set budgets together must not go over the line budget (AV warns). Names come from `lib/naming` (the master file rules, NR7). Nobody types a name.
2. **Pick the settings profile.** AV applies the house profile "Assembled defaults" (section 5): every Advantage+ creative enhancement off, placements chosen, attribution fixed, Advantage audience off, brand safety set. A person can change any setting on any ad set, but must give a reason, and the change shows in orange.
3. **Add creative.** Pick files from the campaign's "12. Creative" folder in Teams, from Canva, or upload. AV checks each file against Meta's specs (ratio, size, length) and shows which placements it fits. One file can be used across many ad sets without re-uploading.
4. **Write copy.** For each ad: primary text, headline, description, call to action, URL. AVA can draft options using the client brain and the Assembled Meta copy rules. The person picks and edits. AVA only fills the grid when its card is pressed.
5. **Build many ads at once.** A grid with one row per ad. Tick which ad sets each ad goes into. Copy a row, change the creative, done. 6 ads across 3 ad sets is 18 Meta ads, built from 6 rows.
6. **Check.** AV runs checks before anything leaves: names, line ids, UTMs on every URL, spec fit, character counts, special ad category, budget against the plan, dates inside the plan, page and Instagram account linked, pixel event chosen.
7. **Preview.** Meta's own preview for each placement, inside AV. A share link can go to the client if wanted (question 309).
8. **Push, paused.** AV creates campaign, ad sets, creatives and ads in Meta, all **paused**. Each created item's Meta id is stored against the AV row.
9. **Read back and verify.** Straight after the push, AV reads every item back from Meta and compares it with what was asked. Any difference (an enhancement Meta turned on, a placement added, a budget rounded) shows in red with "Fix in Meta" (AV pushes the setting again) or "Accept".
10. **Go live.** Any team member presses Go live (Luke, 303). AV sets the ads to active and logs who pressed it in the audit log.
11. **Watch.** A daily check reads live ads built by AV and flags any setting that has drifted since go live (Meta re-enabling things, someone duplicating in Ads Manager). Notice goes to campaign followers.

---

## 5. The "Assembled defaults" profile (every setting visible)

This is a starting list for AJ to confirm. Each line shows AV's value and what Meta does if nothing is sent.

| Setting | AV default | Meta default if not sent |
|---|---|---|
| Advantage+ creative (each feature: text improvements, brightness and contrast, image templates, touch ups, enhance CTA, image animation, video filtering, music, 3D, relevant comments, product extensions, site extensions, reveal details over time, recomposition, destination blurbs, translation, Product showcase) | **Off, one by one** | Some on. From v27 (4 Nov 2026) Meta may switch Product showcase on unless OPT_OUT is sent |
| Related media / multi-media (Meta adds other creatives) | Off | Can be on |
| Multiple text options (Meta mixes your text) | Off, unless the ad gives more than one text on purpose | Varies |
| Placements | Facebook and Instagram feeds, stories, reels. Audience Network, Messenger, Threads, WhatsApp off | Advantage+ placements, everything |
| Advantage audience | Off | On for many objectives |
| Attribution | 7 day click, 1 day view (or the client's KPI setting) | Varies by objective |
| Location | People living in or recently in | Varies |
| Brand safety | Facebook and Audience Network strict | Standard |
| Budget | Lifetime budget on the ad set, equal to the line's net media for the burst | Daily campaign budget |
| Bid strategy | Highest volume unless the line says otherwise | Highest volume |
| URL tags | `utm_source=facebook&utm_medium=cpc&utm_campaign={{campaign.name}}&utm_content={{ad.name}}` | None |
| Status on create | Paused | Active |

Where Meta has removed a control (placements on some Sales and Leads ad sets), AV says so on screen and shows what Meta actually saved after the push.

---

## 6. How it connects to what AV already has

- **Plan lines and names.** Ad set name = Meta ad set naming template, line id last. Pacing and the social dashboard read Meta delivery from Snowflake by that id, so delivery shows on the plan from day one. No change to the `line_item_id` contract or the bursts shape.
- **Budgets.** Net media per burst comes from `lib/mediaplan/burstAmounts.ts`, never a local split. Money is integer cents in AV. Meta also takes budgets in the smallest unit (cents for AUD), so no float maths. AV refuses to push if the ad account currency is not the plan currency (MoliCare's account is in **EUR**; question 306).
- **Client accounts.** `client_platform_accounts` already stores the Meta ad account (`meta_ads`). `clients.idmeta` stores the page id. The builder adds the Instagram account and the pixel (dataset) per client.
- **Teams folders.** `m365_links` already knows each campaign channel's folder. The builder reads "12. Creative" with the existing "AssembledView Provisioning" app, which already has read access to all 28 client sites. No new Microsoft permission for reading.
- **AVA.** Copy drafting reuses `lib/creative/adCopy` (client brain, research, rate limit). Writes into the grid only from a pressed card, as all AVA writes do now.
- **Audit log.** Every push, fix, go live and pause goes through `withAdminAudit`, plus a Meta push log with the exact request and response for support cases.
- **Campaign follow.** Drift notices go to people following the campaign.
- **Creative assets.** Files uploaded in AV already sit in Vercel Blob as `creative_asset` rows. The builder can use those too.

---

## 7. Capabilities and pitfalls

### Access and set up (Meta)
- **One Meta app, owned by Assembled Media's business.** It needs the Marketing API with `ads_management`, `ads_read`, `business_management`, `pages_read_engagement`, `pages_show_list`, and `pages_manage_ads`. Working with accounts owned by clients' businesses needs **App Review** for Advanced Access, and **business verification** of Assembled Media. Meta's docs also describe a "Tech Provider" path for apps serving other businesses. Our case is an agency using its own app on accounts it already manages through partner access. Researched (Luke, 302), see "Meta app access, researched" below.
- **Token: a system user, not a person.** A system user in Assembled Media's Business Manager, given the client ad accounts, Pages and Instagram accounts through partner access. One long lived token, stored as a server secret. AV records which staff member pressed each button, so the audit trail stays personal. If someone leaves, nothing breaks.
- **Pages and Instagram are the usual blocker.** To run ads as a client's Page, the system user needs the "advertise" task on that Page and the Instagram account linked. Several client Pages are owned by the client, so each client must grant this once. AV's settings check (phase 0) will list which clients are missing it.
- **Rate limits.** New apps start on a limited tier: about 300 calls an hour per ad account and a small burst allowance (writes cost 3 points of a 60 point bucket). That is too tight for bulk builds. Full access gives 100,000 plus 40 per active ad per hour. To qualify, Meta wants 500 or more API calls in 15 days with under 15% errors. Phase 0 is read only and will earn this history naturally.
- **Other write limits to design around:** ad set budget can change 4 times an hour; one edit per object every 30 seconds; ad creation per account is capped by its daily spend limit. AV pushes in small batches and backs off using Meta's usage headers.
- **Versions change twice a year or more.** Current is v27.0 (4 November 2026). Each version is supported about two years. AV pins one version in one config value and gets a scheduled reminder to test the next. Recent changes that bite: Advantage+ shopping and app campaigns can no longer be created through the API on any version from 19 May 2026; Messenger Stories placement removed 27 Oct 2026; from v27 Product showcase may be switched on unless opted out; flagged custom conversions and audiences fail on create since 6 Jan 2026; the standard enhancements bundle was replaced by per feature settings in v22.

### What the API can and cannot control
- **Can:** objective, buying type, campaign or ad set budget, schedule, bid strategy, optimisation goal, pixel event, attribution, targeting (age, location, custom and lookalike audiences, Advantage audience on or off), placements where Meta still allows them, brand safety, every individual creative enhancement, multi text options, URL tags, call to action, Page and Instagram identity, status. Previews per placement.
- **Cannot, or only partly:**
  - Ad set placement exclusions are being removed for some Sales and Leads ad sets (reported since August 2026, not dated by Meta). The account level "placement controls" in Business settings still exist and apply to every campaign in the account. Value rules can lower bids on a few placements but not turn them off.
  - Meta may still spend "a small share" on excluded placements when it thinks it helps (reported 5% setting, on by default).
  - Some Advantage+ features are only in Ads Manager for a while before the API gets them. The read back step catches any new feature that comes back "on".
  - Advantage+ sales and app campaigns (the old ASC and AAC) cannot be created by API any more. Advantage+ is now a state Meta works out from the settings. AV will show that state after the push.
- **Policy review is still Meta's.** Ads go into review when activated. AV shows the review status and the rejection reason, and lists rejected ads in the daily check. It cannot stop a rejection.

### Special ad categories and sensitive clients
- **Health (MoliCare, HARTMANN).** Meta restricts health related events and custom conversions. Since 6 January 2026 creating ads with flagged conversions or audiences fails. AV should treat conversion set up for health clients as a manual, approved choice, and default to the traffic pixel event the team already uses.
- **Alcohol (Curatif, Penfolds).** Age 18 plus in Australia, and Meta's alcohol rules. AV locks the age floor for clients marked alcohol.
- **Under 18 audiences (The Y National Youth Survey).** Meta limits targeting of under 18s. AV blocks interest targeting for those ad sets.
- **Financial products (legalsuper), employment, housing, politics.** Special ad categories limit targeting. AV asks for the category on the client record and sets it on every campaign for that client. Wrong category means rejection or account flags.

### Creative from SharePoint and Teams
- **Reading is ready.** The provisioning app already has read access to every client site. AV lists files in the campaign's "12. Creative" folder (and its sub folders), with thumbnails.
- **Big videos must not pass through Vercel.** Vercel functions cap request size and run time. For videos, AV asks Microsoft for a short lived download link and gives that link to Meta, which fetches the file itself (`file_url` on video upload). Images are small and can go through AV. (Confidence 75% that Meta's `file_url` accepts the Microsoft link without extra headers; phase 3 starts with a test.)
- **Re-upload once.** AV stores the Meta image hash and video id against the file, so the same file is used across every ad set without uploading again. A change to the file in Teams makes a new version.
- **Folder discipline.** It works best if final files go in "12. Creative/Final" with sizes in the file name. AV can still read any folder.

### Meta app access, researched (question 302, 14 Dec 2026)
What Meta's own docs say today:
- **App type.** A **Business** app, made in Assembled Media's business portfolio, with the use case "Create & manage ads with Marketing API". Adding it turns on the Marketing API product.
- **Two access tiers for the Marketing API.** *Limited access* comes automatically. It is heavily rate limited, meant for development, and allows 1 system user plus 1 admin system user. *Full access* needs App Review. It is lightly rate limited, opens all Business Manager APIs, and allows 10 system users plus 1 admin. To ask for Full access the app must have made at least 500 Marketing API calls in the last 15 days, with under 15% errors in the last 500 (lowered from 1,500 on 5 May 2026). Meta renamed "Ads Management Standard Access" to Full access in May 2026.
- **Permissions.** For the app's *own* business's ad accounts, standard access to `ads_read` and `ads_management` is enough with no App Review. For ad accounts owned by *other* businesses (our clients' accounts), Meta says "you need advanced access to the ads_read and/or ads_management permissions", approved through App Review one permission at a time. Business verification is also needed. Assembled is a Meta badged partner, so it is very likely already verified (check in Business settings, Security centre).
- **Calls on any tier hit live data.** There is no sandbox for real accounts.
- **Tech Provider is not our path.** That path is for software firms whose app other businesses log into. AV is used only by Assembled staff, on accounts shared with Assembled's business. (Confidence 85%.)

What that means for the phases:
- **Phase 0 (read only) can start on Limited access.** It works straight away on any ad account Assembled Media's business owns. For client owned accounts shared to Assembled, a system user may be refused until `ads_read` has advanced access (confidence 65% that it is refused; the first live run shows it, and the settings check names the accounts it could not read).
- **Order of App Review:** first ask for advanced `ads_read` plus Full access tier, using phase 0 as the screen recording (read only reviews pass more easily). Then ask for advanced `ads_management`, `pages_read_engagement`, `pages_show_list` and `business_management` for phase 2, with the builder as the recording. I write the review answers each time.
- **Fallback while review runs:** the token can be a person's token (Luke's or AJ's) for the settings check only, because a person with a role on the client account can read it. Not recommended for pushing.

### Canva
- **Canva Connect API** lets AV list designs and folders, create a design from a brand template and fill its text and image fields (autofill), resize, and export to PNG, JPG, MP4 or PDF. Canva's docs now say autofill and brand templates need a Pro, Teams or Enterprise plan, multi factor sign in on the account, and an integration with the right scopes. A private integration can be used by the team without Canva's public review (Assembled has **Canva Teams**, Luke 307, so autofill and brand templates are available).
- **Shape in AV:** "Make sizes in Canva". Pick a brand template, AV fills headline, offer and product picture from the ad row, Canva makes the 1:1, 4:5 and 9:16 versions, AV exports them and drops them into the ad row and into "12. Creative/Final". The designer can open the design in Canva to tidy it.
- **Pitfalls:** exports are asynchronous (a job to poll); each person signs in with their own Canva account; Canva usage limits are "to be introduced"; brand templates must be set up with named fields first, which is a design job.

### Copy (AVA)
- AVA drafts primary text, headline and description per ad, for each angle asked, using the client brain, the brief in "01. Brief" and the Assembled Meta copy rules (hooks, angle spread, current specs).
- Character guide in the grid: primary text shows about 125 characters before "See more", headline about 40, description about 30. AV warns, it does not block.
- Pitfall: AVA must not invent offers, prices or claims. Drafts quote the brief and are marked "check claims" when they state a number.

### Data, tracking and reporting
- Pixel (now called dataset) and event come from the client record, set once.
- UTMs added to every URL by default. AV refuses a URL that already carries different UTMs unless the person confirms.
- Because ad set names carry the line id, Fivetran to Snowflake to AV pacing needs no change. Ad names follow the master file so creative reporting groups well.

### Safety
- Nothing goes live from AV without a separate Go live press.
- Pushes are idempotent: each AV row remembers its Meta id, so pressing Push twice updates, it does not duplicate.
- AV never deletes in Meta. "Remove" pauses and archives.
- The Meta token is a real secret, kept in the server environment, never sent to the browser.
- Staff only. A client user can never see the builder. Each push checks that the plan's client owns the ad account.

---

## 8. Phases (each one is a separate go)

**Phase 0. Meta settings check (read only).** Recommended first step.
On each plan's trafficking page, a "Meta settings check" card lists, per live campaign, ad set and ad that carries the plan's MBA or line ids: which creative enhancements are on, placements in use, attribution, Advantage audience, location type, names that do not end in a plan line id, URLs with no UTMs, and currency that is not AUD. No writes to Meta. Needs the Meta app with `ads_read`, a system user token, and the accounts assigned (see the access research in section 7). Earns the API history needed for Full access. A whole account view for admins comes after the first run.
Size: small. About one pack.

**Phase 1. Builder in AV, no push.**
The Meta ads tab: plan lines to campaigns and ad sets, settings profile, ad grid, checks, copy from AVA. Output is saved in AV and can be downloaded as a Meta bulk import sheet as a stop gap (confidence 60% that the bulk sheet carries every enhancement off; the API push in phase 2 is the real answer). New tables for builds, rows and the profile.
Size: medium. Two to three packs.

**Phase 2. Push paused, read back, go live.**
Create in Meta, paused. Read back and verify. Go live press. Audit log and push log. Needs App Review with Advanced Access and `ads_management`.
Size: medium. Two packs, plus Meta's review time (often one to three weeks).

**Phase 3. Creative from Teams.**
"12. Creative" picker, spec checks, crops per placement, video by link, Meta ids stored per file.
Size: small to medium.

**Phase 4. Canva.**
Connect Canva per person, brand template autofill, resize, export into the ad row and the Teams folder.
Size: medium. Depends on Canva plan and templates.

**Phase 5. Daily drift watch and edits.**
Daily read of AV built ads, drift notices, "Fix in Meta". Edit an ad's copy or creative from AV (Meta makes a new creative). Pause and archive from AV.
Size: small.

Later, if wanted: the same pattern for TikTok, Pinterest and LinkedIn, which all have create APIs.

---

## 9. Data AV will keep (for the build, not now)

- `meta_ad_builds`: one per plan version and campaign, status draft, pushed, live.
- `meta_ad_build_items`: one row per campaign, ad set, creative or ad. Holds the settings asked for, the plan line id, the Meta id, last push and last verify result.
- `meta_settings_profiles`: the house profile and any client profile.
- `meta_push_log`: request and response for each Meta call, kept for support.
- Client record: Instagram account id, pixel id, special ad category, alcohol or health flags.

Migration and Drizzle numbers come from the coordinator when a build is approved. SQL is written for you to run, never applied by AI.

---

## 10. What it needs from people

- Luke or AJ: create the Meta app under the Assembled Media business, add a system user, and assign it the client ad accounts, Pages and Instagram accounts (a step list will come with phase 0).
- Each client that owns its own Page: one approval to let Assembled Media advertise as the Page (most already have).
- AJ: confirm the "Assembled defaults" table in section 5.
- Phase 2: complete Meta's App Review form (screen recording of the builder, privacy policy URL). I will write the answers.
- Phase 4: a Canva brand template per client with named fields.

---

## 11. Risks in one list

1. Meta keeps moving controls. Read back and daily drift watch are how AV stays honest.
2. App Review can take weeks and can be refused at first. Phase 1 does not need it. Phase 0 works without it on Assembled owned accounts and may need advanced `ads_read` for client owned accounts.
3. Client Page and Instagram permissions are patchy. Phase 0 lists the gaps.
4. Health and alcohol rules. Locked defaults per client flag.
5. Currency mismatch (MoliCare EUR). Push blocked until resolved.
6. Large videos. Fetch by link, not through Vercel.
7. Canva plan and template set up. Phase 4 waits on it.
8. People still editing in Ads Manager. Drift watch shows it. Meta always wins (Luke, 311): AV updates its record to match Meta and flags the change.

---

## 12. Questions for Luke (300 to 313): ANSWERED 14 Dec 2026

Luke's answers, 14 Dec 10:38am: 300 yes. 301 yes. 302 no, research Meta's app access ourselves (done, section 7). 303 any team member can push and go live. 304 yes. 305 no fixed mapping: a plan line can have several campaigns and ad sets, set by the person (section 4 step 1). 306 yes, block. 307 Canva Teams. 308 yes. 309 not in the first build. 310 yes. 311 Meta always wins. 312 build the feature (phase 0 first, no pilot gate). 313 no.

The original questions, for the record:

300. Approve phase 0 (read only Meta settings check on each plan and per account) as the first step? **Recommended: yes.**
301. Should the Meta app and system user live in the Assembled Media Business Manager (business id ending 9769)? **Recommended: yes.**
302. Ask our Meta partner contact to confirm App Review with Advanced Access is the right path (not Tech Provider) before phase 2? **Recommended: yes, AJ asks.**
303. Who may press Push and Go live? **Recommended: any staff member can build and push paused; Go live needs an admin or the campaign lead.**
304. Should AJ own and sign off the "Assembled defaults" settings profile in section 5? **Recommended: yes, AJ signs off before phase 1 is built.**
305. One Meta ad set per plan line (line id last in the name), grouped into campaigns by objective? **Recommended: yes, matching the naming workbook.**
306. If the Meta ad account currency is not the plan currency (MoliCare is EUR), what should AV do? **Recommended: block the push and show the mismatch. A person sets budgets in Meta by hand for that account.**
307. Which Canva plan does Assembled Media have (Pro, Teams or Enterprise)? **Recommended: tell me; if it is Teams or Enterprise, phase 4 goes ahead as planned.**
308. Where should final creative live in Teams? **Recommended: "12. Creative/Final" in each campaign folder, with the size in the file name. AV reads any folder but suggests this one.**
309. Should clients approve ads in AV before Go live, using Meta preview links? **Recommended: not in the first build. Staff share preview links by email when a client asks. Add client approval later if wanted.**
310. Should AVA write copy drafts only on request (a "Write copy" press per ad or per batch)? **Recommended: yes, on request only, filled from a pressed card.**
311. If someone changes an AV built ad in Ads Manager after go live, who wins? **Recommended: Meta wins. AV flags the change in the daily check and offers "Put back AV setting".**
312. Should the builder start with one pilot client? **Recommended: yes, Curatif (always on, many static variations, clean naming), then Golf or PGA.**
313. Advantage+ campaigns: should AV build them at all? **Recommended: not in the first build. AV builds manual campaigns with every Advantage option set explicitly. Revisit once phase 2 is stable.**

---

## Sources checked (14 Dec 2026)

- Meta Marketing API rate limiting: https://developers.facebook.com/documentation/ads-commerce/marketing-api/overview/rate-limiting.md
- Meta Marketing API use cases and permissions: https://developers.facebook.com/documentation/development/create-an-app/marketing-api-use-cases.md
- Meta system users: https://developers.facebook.com/docs/business-management-apis/system-users/overview
- Meta ad creative reference v27.0: https://developers.facebook.com/docs/marketing-api/reference/adcreative/
- Meta multi-media ads: https://developers.facebook.com/documentation/ads-commerce/marketing-api/ad-creative/multi-media-ads
- Meta v22 changes to Advantage+ creative enhancements: https://developers.facebook.com/blog/post/2025/01/17/marketing-api-v22-impacts-to-advantage-plus-creative-enhancements/
- Version and change tracker (third party, cross checked): https://adstackwatch.com/platforms/meta/
- Placement exclusions removal (third party reports, not dated by Meta): https://marketplacemax.com/insights/meta-ad-set-placement-exclusions-removed-account-controls-2026/
- Canva Connect autofill guide: https://www.canva.dev/docs/connect/autofill-guide/
- Canva brand templates API: https://canva.dev/docs/connect/api-reference/brand-templates/
- Microsoft Graph download file content: https://learn.microsoft.com/en-us/graph/api/driveitem-get-content?view=graph-rest-1.0
