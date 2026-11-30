# UX1 item 8: client identity panel

Status: BUILT, 30 Nov 2026. Luke picked the recommended answers (I1 A, I2 A, I3 B, later). Shipped as a pack for the release after 1 Dec; Luke smokes the hub by hand.

Source: the 29 Nov usability and sync review, item 8. A client's names live in at least seven places, each with its own admin screen, so a missing link shows up later as an unmatched Xero invoice or missing delivery.

## What the panel shows

One section on the client hub (`/client/[slug]`, admin only), titled Identity. One row per system:

| System | Where the link lives | Shows | Fix link |
|---|---|---|---|
| App record | `clients` | name, MBA identifier, slug, name aliases | client details slide-over |
| Xero | `xero_contact_links` (`xero_contact_key` → `client_id`), names from `xero_contacts` | linked contacts, or "No Xero contact linked" | Finance > Xero > Unlinked contacts |
| Ad platforms | `client_platform_accounts` (active rows), plus the older `clients.id*` columns as "old field" | each platform and account | `#platform-accounts` on the hub |
| Web report | `client_web_reports` (GA4 property, GSC site, status) | properties and status | `/admin/web-reports/[slug]` |
| MyHours | `myhours_links` where `client_id` matches | linked MyHours names | `/admin/myhours-mapping` |
| Fireflies | `clients.client_name_aliases` and the title phrases (`phrasesForClient`) | phrases that attribute meetings, last meeting date | `/admin/fireflies-unattributed` |
| Microsoft 365 | `clients.sharepoint_site_url`, `teams_group_id` | site and Teams group | `/admin/m365-reconciliation` |
| Finance owner | `client_finance_owners` | owner name | Finance > Owners |

Each row is Linked, Missing or Not ready (its table not applied yet). Missing rows sort first. Read only: the panel changes nothing, it links to the screen that does.

## Live gaps (30 Nov 2026, 46 non-test clients, read only)

| Link | Clients that have it |
|---|---|
| Xero contact | 14 |
| Ad platform account (new table) | 3 (most IDs still sit in the older `clients.id*` columns) |
| Web report | 2 |
| MyHours | 40 |
| SharePoint site | 26 |
| Finance owner | 25 |
| Name aliases | 10 |

## How it's built

- One server loader, `lib/clients/identity.server.ts` `loadClientIdentity(clientId)`, running eight small reads in parallel. Each read is wrapped so a missing table gives "Not ready" for that row, never a broken page. New per-client queries for Xero links and MyHours (today's reads load every row).
- A pure `buildIdentityRows` that turns the reads into the rows above, with tests.
- `ClientIdentitySection` rendered by the hub page (server component, already admin only), using `Panel` and the shared status chips. No new route, no new table, no switch (admin only and read only).
- Brain: client hub module page and BLAST-RADIUS row for the loader.

Effort: M, about a day. Confidence 85% that the eight sources are the right ones. It would go up if Luke names any other system where a client name has to match (for example Snowflake delivery advertiser names).

## Questions for Luke

| # | Question | Recommended |
|---|---|---|
| I1 | Build the read-only panel on the client hub as above? | A: yes |
| I2 | Show the older `clients.id*` platform columns too, marked "old field"? | A: yes. Most clients' IDs are still there, so leaving them out would show 43 clients as missing |
| I3 | Also a one-page list of every client's gaps (a "Missing links" view on Data quality)? | B: later, after the panel is used |
