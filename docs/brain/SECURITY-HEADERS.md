# Security headers and the content security policy

Decision S27 A: check what Vercel sends, add a baseline of security headers, run the content security policy (CSP) in report-only mode for two weeks, then enforce it.

- Builder: `lib/security/headers.ts` (the one place the headers and the policy string are built).
- Applied by: `middleware.ts` (`applySecurityHeaders`, on every response middleware handles).
- Reports: `POST /api/csp-report` (`app/api/csp-report/route.ts`, parser `lib/security/cspReport.ts`). Open with no session only while `security_headers` is on (middleware). Switched off, it is gated like any API route: 401 with no session, 403 in a client view.
- Tests: `lib/security/__tests__/headers.test.ts` (pins the policy string), `headers.auth0.test.ts` (Auth0's cookies, cache headers and redirects survive, real Auth0 client), `zodJitless.test.ts`, `app/api/csp-report/__tests__/route.test.ts`.

## Switches (both `source: "vercel"`, owner Luke, off)

| Switch | Env var | Turning it on |
|---|---|---|
| `security_headers` | `SECURITY_HEADERS` | Every response middleware handles gets the baseline headers. Every page gets the policy as `Content-Security-Policy-Report-Only`. Nothing is blocked by the policy. |
| `csp_enforce` | `CSP_ENFORCE` | The same policy moves to `Content-Security-Policy`: the browser blocks what it reported. Needs `security_headers` on (`requires`). |

Both are read in middleware, which can't query the database, so they are set in Vercel and need a redeploy. Retirement (S16): 14 days after each is confirmed on in production, the next batch deletes it and its off path. `/admin/features` can't show their on-since or retirement dates (a Vercel switch writes no switch events) and says so on the row, so note the day each goes on. Once `csp_enforce` retires the report-only path goes with it.

## Step 1: check what Vercel sends today

Run in PowerShell. The repo names the domain `assembledview.com.au` (handbook `01-orientation.md`, the partner ingest mailbox, the Fireflies internal domains). Whether the app is served on the apex or on a subdomain is not in the repo: no config file names a host, and the origin comes from env (`NEXT_PUBLIC_APP_URL`, `AUTH0_BASE_URL`, `APP_BASE_URL`, `VERCEL_URL`). The commands use the apex; if you log in on a subdomain, use that host in every command on this page.

```powershell
curl.exe -sI https://assembledview.com.au/privacy
curl.exe -sI https://assembledview.com.au/api/me
curl.exe -sI https://assembledview.com.au/brand/logo-inverted-white.png
```

- `/privacy`: a public page (no login), so it renders and shows page headers.
- `/api/me`: an API route (a 401 with no session is expected; look at the headers).
- `/brand/logo-inverted-white.png`: a static file. Middleware never runs on static files, so this shows only what Vercel adds.

Look for: `strict-transport-security`, `x-content-type-options`, `referrer-policy`, `x-frame-options`, `permissions-policy`, `content-security-policy`, `content-security-policy-report-only`.

- None of them (or only `strict-transport-security`): turn `security_headers` on. Vercel sending HSTS is fine: ours has the same value.
- Any of the others already set (a Vercel project header or firewall rule): leave the switch off and tell the next batch which, so the duplicate is removed from `BASELINE_SECURITY_HEADERS` first.

## Step 2: smoke a preview deploy before production

Set `SECURITY_HEADERS=on` on a preview deployment first. Nothing in the repo has run on Vercel's edge, which must apply the forwarded request headers and Auth0's rolled session cookie together (C-316). On the preview:

- Log in. You land on the dashboard.
- Wait a minute, then reload. You are still logged in (the session cookie rolled).
- As an admin, start a client view, open a client page, then end the client view.
- Log out. You land on the login page, and the dashboard asks you to log in again.
- In the browser's developer tools, check one page response has `content-security-policy-report-only` and one `/api/me` response has `x-frame-options` but no policy.

Then turn it on in production and run the same three commands. Expect the baseline on the first two, the report-only policy on `/privacy` only, and nothing new on the static file.

## Baseline headers

| Header | Value | Why |
|---|---|---|
| `Strict-Transport-Security` | `max-age=63072000` | HTTPS only for two years on this host. No `includeSubDomains` or `preload` until every subdomain is confirmed HTTPS-only. |
| `X-Content-Type-Options` | `nosniff` | No MIME sniffing. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Other sites see our origin, never the path (paths carry client slugs and MBA numbers). |
| `X-Frame-Options` | `SAMEORIGIN` | Only the app may frame its pages. The creative mockup frames `/api/creative-assets/[id]/preview/` (HTML5 zips), so `DENY` would break it. No other site frames the app: no client dashboard, Splash or partner embed, and Auth0 v4 uses redirects, not frames. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | Off for features the app never uses. Clipboard stays open: the Expert grid paste reads it. |

## The policy

Scripts use a per-request nonce with `'strict-dynamic'`:

- Every page renders per request (the root layout reads the session), so a nonce costs no static page. `/privacy` and `/data-deletion` were `force-static`; B55 removed that, because a page prerendered at build has no nonce on its scripts. Lint refuses a page or layout that exports `dynamic = "force-static"` (or `"error"`), `revalidate` or `generateStaticParams`, with a message naming the nonce (`eslint.config.mjs`, self-test `scripts/__tests__/eslint-prerender.test.mjs`). `lib/security/__tests__/nonceRender.test.tsx` renders the layout and checks the theme script carries the request's nonce.
- Next 15 reads the nonce from the policy on the request headers and stamps it on its own scripts. Scripts those load (chunks) are trusted through `'strict-dynamic'`.
- The one inline script the app adds is next-themes' theme script. `ServerAuthScope` reads the nonce (`readNonce`) and passes it down to `ThemeProvider`.
- Middleware drops any `Content-Security-Policy` or `Content-Security-Policy-Report-Only` header the client sent before it sets ours on the forwarded request, so Next and `readNonce` only ever see our nonce.
- Hashes can't work: Next streams per-request inline scripts.
- `'unsafe-inline'` for scripts would let any injected script run, which is what the policy is for.
- zod runs jitless in the browser: `instrumentation-client.ts` calls `config({ jitless: true })` before any app module loads. Without it zod 4 probes `new Function("")` the first time an object schema is built (plan, scope, publisher, team and task forms), and every such page load would send an `eval` report from our own chunk. The forms validate through zodResolver's async parse, which never used zod's compiled parsers: same results and the same speed (B55fix notes). Test: `lib/security/__tests__/zodJitless.test.ts`.

| Directive | Sources | What needs it |
|---|---|---|
| `default-src` | `'self'` | Everything not listed below. |
| `script-src` | `'self'` nonce `'strict-dynamic'` (+ `'unsafe-eval'` in `next dev` only) | Next scripts and chunks; next-themes. Google Tag Manager (`gtm.js` carries the nonce) and the Clarity scripts it adds, for admins on production only (see below). No host is listed: `'strict-dynamic'` ignores host lists. |
| `style-src` | `'self' 'unsafe-inline' https://www.googletagmanager.com https://tagmanager.google.com https://fonts.googleapis.com` | React style props, Recharts, next/font and the chart `<style>` (`components/ui/chart.tsx`). Google hosts: GTM preview mode (Tag Assistant) only. |
| `img-src` | `'self' data: blob: https:` | Meta, TikTok and CM360 creative thumbnails (`*.fbcdn.net`, `graph.facebook.com`, `*.tiktokcdn.com`, `*.2mdn.net`), client and publisher logos, Vercel Blob public images (`*.public.blob.vercel-storage.com`), data URLs from mockups, object URLs. Too many CDN hosts to list without breaking thumbnails. |
| `media-src` | `'self' data: blob: https:` | Creative videos (same origin through `/api/creative-assets/[id]/download`, platform preview URLs), object URLs for video frames. |
| `font-src` | `'self' data: https://fonts.gstatic.com` | next/font (Plus Jakarta Sans, Instrument Serif) and Geist are self-hosted. `fonts.gstatic.com`: GTM preview mode only. |
| `connect-src` | `'self' data: https://vercel.com https://www.googletagmanager.com https://*.clarity.ms https://c.bing.com` | Same-origin API calls. `data:`: chart and Gantt PNG export fetches a canvas data URL. `vercel.com`: creative uploads go from the browser to the Vercel Blob API (`lib/config/endpoints.ts` `VERCEL_BLOB_API_URL`). GTM, and Clarity's collect hosts (`[a-z].clarity.ms`, `c.bing.com`, as Clarity's CSP page lists). |
| `frame-src` | `'self'` | HTML5 creative previews. |
| `worker-src` | `'self' blob:` | Room for library workers; none found today. |
| `object-src` | `'none'` | No plugins. |
| `base-uri` | `'self'` | No `<base>` hijack. |
| `form-action` | `'self'` | Forms post to the app only. |
| `frame-ancestors` | `'self'` | Same as `X-Frame-Options`. |
| `report-uri` / `report-to` | `/api/csp-report` (absolute) | Violation reports. `Reporting-Endpoints: csp="…"` goes with it. |

Not loaded from the browser (server only, so not in the policy): Auth0 (redirects), Supabase, Snowflake, Xero, Fireflies, Microsoft Graph, My Hours, ScreenshotOne, Anthropic, Google APIs. Canva and Google Analytics are not used in the app. Vercel Analytics is not installed. A GTM tag that needs another origin (Google Analytics, Ads) is a policy change first, or it is blocked once `csp_enforce` is on.

The policy goes on page responses only. API routes set their own when they need one (the HTML5 preview sends `sandbox allow-scripts`). Redirects and JSON responses get the baseline only.

## Google Tag Manager and Microsoft Clarity

- Container `GTM-MXWKBM78`, a constant in `lib/analytics/gtm.ts` (public, so not an env var). Loaded by `components/analytics/GoogleTagManager.tsx` from `ServerAuthScope`: Google's standard snippet as one nonce'd inline script (push the `gtm.js` event, then add `gtm.js?id=` with the same nonce). Keep it one inline script: a separate `<script async src>` is hoisted into `<head>` by React 19 and can run before the push. No `<noscript>` iframe, the app needs JavaScript.
- Who gets it (`gtmContainerFor`): an `admin` session, not in a client view, on `VERCEL_ENV=production`. Clients, client views, anyone with no session (the login flow included), previews and localhost never load it. A signed-in admin on `/privacy` or an error page does load it. Test: `lib/analytics/__tests__/gtm.test.ts`, `nonceRender.test.tsx`.
- Clarity is a tag inside GTM (template "Microsoft Clarity - Official"), not app code. `<body data-clarity-mask="True">` (`app/layout.tsx`) masks every word and input whatever the Clarity project's masking mode says. Page URLs are still recorded (C-660).
- Whoever can publish the GTM container can run script in an admin's session. Keep publish rights to Luke.

## Reading the reports

- Vercel > project `avmediaplan` > Logs, search `[csp-report]`.
- Each line is JSON: `directive`, `blocked` (an origin, or `inline`, `eval`, `data`, `blob`), `page` (path only), `source` (origin and path), `line`, `disposition` (`report` while report-only).
- Nothing personal is logged: no query string, script sample, referrer, user agent or IP.
- The route answers 204 with no body, 400 for a body with no violation, 413 over 64 KB, 429 past 120 reports a minute per server instance.
- Ignore reports whose `blocked` or `source` is a browser extension (`chrome-extension`, `moz-extension`, `safari-web-extension`).
- Preview deployments: the Vercel toolbar (`vercel.live`) injects a script without a nonce and will report there. Production has no toolbar.

A report from our own code means the policy or the code needs a change before enforcing: add the origin in `buildContentSecurityPolicy` (and update the pinned test), or remove the load.

## Enforcing

- After two weeks of `security_headers` on with no report from our own code, set `CSP_ENFORCE` on in Vercel and redeploy. zod no longer reports `eval` (it runs jitless in the browser), so an `eval` report from our own chunk is a real finding.
- Run `curl.exe -sI https://assembledview.com.au/privacy`: the policy is now `content-security-policy`.
- Smoke the main pages once (dashboard, a campaign dashboard, plan edit, pacing, finance, creative mockup, AVA chat with a file download).
- To back out: turn `CSP_ENFORCE` off and redeploy. Reports keep flowing in report-only mode.

## Costs and limits

- `/privacy` and `/data-deletion` render per request (needed for the nonce), whatever the switches say. Each view is a function call that reads the session, not a CDN hit (C-317).
- While `security_headers` is off, middleware sets no policy on the request. A policy header a client sends itself then gives the theme script that nonce on that client's own page only: no other viewer is affected and pages are not cached.
