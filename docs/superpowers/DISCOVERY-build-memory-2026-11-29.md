# Discovery: production build memory

Status: built on the branch, waiting for Luke's review and a Vercel preview build. Durable rules live in `docs/brain/BUILD-MEMORY.md`.

## Goal

Fit `next build` comfortably on the Vercel standard builder (4 cores, 8 GB for the whole container) without Enhanced Builds. Target: peak process tree memory at or under 5.5 GB with a heap setting at or under 4096, no change to what the build outputs.

## What was there

- Next.js 15.5.28, webpack (not Turbopack), React 18.
- Type check and lint were already outside `next build` (`ignoreBuildErrors`, `ignoreDuringBuilds`), gated in CI (`npm ci + tsc`, `lint + guard checks`) and in `gate:main`. Step 2a of the brief was already done.
- `experimental.webpackMemoryOptimizations` was on. No `productionBrowserSourceMaps`, no custom `devtool`, `serverSourceMaps` at its default (off).
- Vercel evidence (29 Nov): `060811a` built READY with `NODE_OPTIONS=--max-old-space-size=5120`; several builds of `claude/project-thread-yz5xdz` and the release branch died with `SIGKILL` and an "Out of Memory" report about 95 s into "Creating an optimized production build".

## Method

Local container: 4 cores, Linux, Node 22. A sampler read the RSS of every process under `next build` from `/proc` once a second and tagged each sample with the build phase from the log. Database calls during static generation fail fast here (no database), so static generation runs longer locally than on Vercel; its memory is still representative. A webpack plugin recorded module counts, the largest packages and files, and entry sizes per compiler.

## Findings

1. **The compile ran in the main process.** Next only uses its build worker when `next.config` has no `webpack` function (`node_modules/next/dist/build/index.js`, `useBuildWorker`). Ours has one, so server, edge and client compiled in the main process, and that process still held about 4.4 GB through page data collection and static generation while 3 to 6 static workers started under it. Peak 7.7 GB at heap 5120.
2. **The webpack disk cache was the real weight.** `.next/cache/webpack/server-production` was 2.4 GB (client 461 MB, edge 32 MB). The last 15 s of the server compile, when the pack is written, took the worker from 3.9 to 6.3 GB. A rebuild that reads the pack back (what Vercel does when it restores the build cache) reached 7.2 GB during the compile. This is the OOM the builds hit.
3. **Bundle analysis.** Server compile: 9,791 modules, 78.8 MB of source. Largest packages: pdf-parse 8.1 MB (it ships four pdf.js builds), zod 3.9, date-fns 2.1, cheerio 2.1, undici 1.8 (from cheerio), recharts 1.2, `@anthropic-ai/sdk` 0.9, exceljs 0.9, pptx-automizer 0.9, jszip 0.8. Largest files: the edit page (805 KB), `CampaignPageAssembly.tsx` (796 KB), `containerChannelConfig.ts` (762 KB), `MediaChannelContainer.tsx` (625 KB). Largest server entries: `/api/chat-v2` and `/api/campaign-reads/generate` (5.5 MB each). Client compile: 4,503 modules, 32.8 MB; largest entries `/client/[slug]` and `/dashboard/[slug]` (1.7 MB). The client compile peaked near 1.3 GB and was never the problem.
4. No app code imports test fixtures. Test files are compiled only by the type check, not by the build.

## Measurements (peak process tree RSS)

| Run | Heap | Peak | Compile time |
|---|---|---|---|
| Before | 5120 | 7,730 MB | 2.5 min |
| A. Build worker on | 5120 | 7,017 MB (compile); 2.9 GB after | 2.4 min |
| A | 4096 | 6,530 MB | 2.4 min |
| A + server-only packages external | 4096 | 6,299 MB fresh, 7,205 MB with cache | 2.3 min, 89 s |
| A + no webpack disk cache at all | 4096 | 2,914 MB fresh, 3,005 MB second run | 107 s, 88 s |
| A + externals + server/edge cache off | 4096 | 2,649 MB fresh, 2,900 MB with client cache | 99 s, 67 s |
| **A + server/edge cache off (chosen)** | 4096 | **3,121 MB fresh, 3,150 MB with client cache** | 103 s, 114 s |
| Final full build on `1bf31cf` | 4096 | **3,060 MB** | 113 s |

Times are local and include noise of about ±15 s. The final build's route table (424 lines: every route, its type, size and First Load JS), the shared First Load JS (108 kB) and middleware (119 kB) match the before build line for line.

## Changes made

1. `experimental.webpackBuildWorker: true` (explicit, because of the custom `webpack` function).
2. `config.cache = false` for production server and edge compiles. The client keeps its cache.
3. `scripts/check-build-memory.mjs` and the CI "npm run build" job: fail over 5,500 MB at heap 4096. `build:gate` heap 6144 → 4096.
4. Brain: `BUILD-MEMORY.md`, one INVARIANTS line, `env.local.example` note.

## Options not taken

- **`serverExternalPackages` for pdf-parse, cheerio, pptx-automizer, exceljs, jszip, `@anthropic-ai/sdk`.** Saves about 0.4 GB more. Not needed for the target, and each moves a package from the bundle to output tracing, which needs a runtime check on a preview (pdf-parse picks its pdf.js build by a computed path). Kept in `BUILD-MEMORY.md` as the next lever.
- **Lazy loading exceljs and the PDF libraries in the channel containers and plan pages.** Client compile is not the peak. It would shrink client bundles but means edits in `app/mediaplans/_form` and the containers, which other threads are moving.
- **Turbopack (`next build --turbopack`).** Production Turbopack builds are beta in 15.5. With the webpack build at about 3 GB there is no memory reason to change bundler now; it would need the full test and smoke gate first.
- **`experimental.cpus`.** Static generation now peaks under 3 GB with the default workers; no change needed.

## For Luke

- Vercel env: `NODE_OPTIONS=--max-old-space-size=5120` can stay; 4096 is what CI checks with, and the build no longer needs more. Changing it is optional and is a Vercel setting, so it is yours.
- The type check gate is unchanged: CI job `npm ci + tsc` on every PR and on main, and `npm run typecheck` first in `gate:main`.

Confidence: 95% that Vercel builds stop running out of memory (the remaining 5% is the Vercel container's own overhead, which the preview build measures).
