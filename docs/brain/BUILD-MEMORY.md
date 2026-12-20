# Build memory

The production build must fit the Vercel standard builder: 4 cores, 8 GB for the whole container. A build over it is SIGKILLed mid-compile ("Out of Memory" in the build system report). Enhanced Builds are not needed and not bought.

## What keeps it low

Each item below is load-bearing. Removing one brings the OOM back.

| Setting (`next.config.mjs`) | Why |
|---|---|
| `typescript.ignoreBuildErrors: true` | Type check runs in CI and `gate:main` (`npm run typecheck`), not inside `next build`. |
| `eslint.ignoreDuringBuilds: true` | Lint runs in CI and `gate:main` (`npm run lint`). |
| `experimental.webpackMemoryOptimizations: true` | Smaller webpack heap, small time cost. |
| `experimental.webpackBuildWorker: true` | Server, edge and client each compile in a child process that exits when done. Next switches this off by itself whenever `next.config` has a custom `webpack` function, which ours has, so it must stay explicit. Without it the compile heap (~4.4 GB) stayed in the main process under the static generation workers. |
| `config.cache = false` when `!dev && isServer` | No webpack disk cache for the server and edge compiles. The server pack was 2.4 GB: writing it took a fresh compile to 6.3 GB, and reading it back from the Vercel build cache took a cached compile to 7.2 GB. Off, the compile peaks near 3 GB and is no slower. The client keeps its cache. |

No page is prerendered at build time. `components/ServerAuthScope.tsx` (root layout) reads `headers()` first, for the CSP nonce, which makes every page render per request. So the build never opens a database connection: CI builds with no Postgres.

`productionBrowserSourceMaps` is off (default) and there is no custom `devtool`. Keep both.

## Numbers (local, 4 cores, Linux, process tree RSS, `NODE_OPTIONS=--max-old-space-size=4096`)

| Build | Peak |
|---|---|
| Before, heap 5120 | 7.7 GB (compile 7.0, then 4.4 GB held through static generation) |
| Build worker only, heap 4096 | 6.5 GB (compile), 2.9 GB after |
| Build worker and server cache off, fresh | 3.1 GB |
| Same, with the previous build's cache | 3.2 GB |

Full detail and the options not taken: `docs/superpowers/DISCOVERY-build-memory-2026-11-29.md`.

## Guard

CI job "npm run build" runs `node scripts/check-build-memory.mjs` with `NODE_OPTIONS=--max-old-space-size=4096`. It runs `next build`, samples the whole process tree once a second, and fails over `BUILD_MEMORY_LIMIT_MB` (default 5500). Raise the ceiling only with a measurement and a line here saying why. `npm run check:build-memory` runs it locally (Linux only; elsewhere it builds and skips the check).

## When a batch adds weight

- Server-only libraries webpack parses for nothing can go in `serverExternalPackages` (measured: pdf-parse, cheerio, pptx-automizer, exceljs, jszip and `@anthropic-ai/sdk` together saved about 0.4 GB). Not taken yet: each needs its function checked on a Vercel preview, since output tracing then has to copy the package (pdf-parse loads its pdf.js build by a computed path).
- A heavy browser library in a client component that only an action needs (Excel, PDF, canvas) loads through `await import()` in the handler, not a top-level import.
- Never put `next build` back in charge of type checking or lint.
