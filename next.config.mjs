/** @type {import('next').NextConfig} */
const nextConfig = {
  // postgres uses Node builtins (crypto/stream/net). Keep it out of webpack
  // bundles — especially Edge instrumentation, which still traces dynamic imports
  // from instrumentation.ts unless warmers live in instrumentation.node.ts.
  serverExternalPackages: ["postgres"],
  typescript: {
    // Type checking is its own step, not part of the build. `next build` ran
    // tsc over the whole repo inside the same process as the compile, which on
    // a 4-core / 8 GB Vercel builder pushed the optimize phase into swap and
    // the build past the 45-minute kill. `npm run typecheck` is a step in
    // `gate:main` and in CI, so nothing is unchecked — it just no longer
    // shares a heap with webpack.
    ignoreBuildErrors: true,
  },
  eslint: {
    // Same split as typecheck: lint is `npm run lint` in `gate:main`, not a
    // second analysis pass sharing the Vercel webpack heap.
    ignoreDuringBuilds: true,
    // `next lint` paths: the defaults plus hooks, contexts and middleware.ts,
    // so the C-200 Codex boundary (scripts/codex-boundary.mjs) covers them (B51).
    dirs: ["app", "components", "lib", "src", "data", "hooks", "contexts", "middleware.ts"],
  },
  async redirects() {
    return [
      // FN7 — legacy finance paths → sections (permanent; no ?tab= hop)
      { source: "/finance/billing", destination: "/finance/invoicing", permanent: true },
      { source: "/finance/media", destination: "/finance/invoicing", permanent: true },
      { source: "/finance/scopes", destination: "/finance/invoicing", permanent: true },
      { source: "/finance/retainers", destination: "/finance/invoicing", permanent: true },
      { source: "/finance/sow", destination: "/finance/invoicing", permanent: true },
      { source: "/finance/receivables", destination: "/finance/invoicing", permanent: true },
      { source: "/finance/home", destination: "/finance/invoicing", permanent: true },
      { source: "/finance/publishers", destination: "/finance/costs/invoices", permanent: true },
      { source: "/finance/accrual", destination: "/finance/costs/accruals", permanent: true },
      { source: "/finance/forecast", destination: "/finance/forecasting", permanent: true },
      // FN1 / FIN-1 tab deep-links (query) → sections
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "billing" }],
        destination: "/finance/invoicing",
        permanent: true,
      },
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "payables" }],
        destination: "/finance/costs/invoices",
        permanent: true,
      },
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "accrual" }],
        destination: "/finance/costs/accruals",
        permanent: true,
      },
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "forecast" }],
        destination: "/finance/forecasting",
        permanent: true,
      },
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "report" }],
        destination: "/finance/investment",
        permanent: true,
      },
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "queue" }],
        destination: "/finance/xero",
        permanent: true,
      },
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "xero-queue" }],
        destination: "/finance/xero",
        permanent: true,
      },
      {
        source: "/finance",
        has: [{ type: "query", key: "tab", value: "overview" }],
        destination: "/finance/invoicing",
        permanent: true,
      },
      // Q646: Finance opens Month-end. Not permanent, so a browser never caches a landing that may change.
      { source: "/finance", destination: "/finance/month-end", permanent: false },
      { source: "/learning", destination: "/knowledge", permanent: true },
      { source: "/learning/:path*", destination: "/knowledge/:path*", permanent: true },
    ]
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    // Low-risk webpack behaviour that cuts peak heap at a small compile-time
    // cost. Needed on the 8 GB Vercel builder; see memory-usage.mdx.
    webpackMemoryOptimizations: true,
    // Compile server, edge and client each in a child process that exits when
    // it is done. Next turns this off by itself when next.config has a custom
    // `webpack` function (ours does), so the compile heap stayed in the main
    // process (~4.4 GB) through page data and static generation, under the
    // static workers. See docs/brain/BUILD-MEMORY.md.
    webpackBuildWorker: true,
  },
  outputFileTracingIncludes: {
    "/api/planning/export-deck": ["./lib/planning/export/assets/**"],
    // CC4: the three contract templates are read from disk.
    "/api/clients/[id]/contract": ["./lib/clientOnboarding/contracts/assets/**"],
    // Onboarding form: the brand kit letterhead is read from the same folder.
    "/api/clients/[id]/details": ["./lib/clientOnboarding/contracts/assets/**"],
    "/api/mediaplans/mba/[mba_number]/response-skeleton": ["./lib/planning/export/assets/**"],
    "/api/planning/insight": ["./lib/ava/skills/content/**"],
    "/api/chat-v2": ["./lib/ava/skills/content/**", "./lib/reports/assets/v5/**"],
    "/api/campaign-reads/generate": ["./lib/ava/skills/content/**"],
    // B10 (B9 review 3): the on-demand deck routes build the v5 deck through
    // runOnDemandDeck, which reads the template from disk (same files the
    // deleted export-report entry listed).
    "/api/reports/on-demand": ["./lib/reports/assets/v5/**", "./lib/ava/skills/content/**"],
    "/api/cron/on-demand-decks": ["./lib/reports/assets/v5/**", "./lib/ava/skills/content/**"],
    "/api/admin/reports/runs/[id]/generate": ["./lib/reports/assets/v5/**", "./lib/ava/skills/content/**"],
    "/api/mba/generate": ["./public/brand/**"],
    "/api/scopes-of-work/generate-pdf": ["./public/brand/**"],
  },
  webpack: (config, { isServer, dev }) => {
    config.resolve.extensionAlias = { ".js": [".js", ".ts", ".tsx"] }

    // No webpack disk cache for the production server compile. Its pack was
    // 2.4 GB: writing it pushed a fresh build's compile to 6.3 GB, and reading
    // it back from the Vercel build cache to 7.2 GB, both past what the 8 GB
    // builder leaves us. Off, the compile peaks at 2.5 GB and is no slower.
    // `isServer` covers server and edge; the client keeps its cache.
    // See docs/brain/BUILD-MEMORY.md.
    if (!dev && isServer) config.cache = false

    if (isServer) {
      config.externals = config.externals || []
      config.externals.push({
        "snowflake-sdk": "commonjs snowflake-sdk",
      })
    }

    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback, // Keep any existing fallbacks
        fs: false,
        'jpeg-exif': false, // This is a dependency of pdfkit that uses 'fs'
        'png-js': false, // Another dependency of pdfkit that can cause issues
      }
      // Dev: first compile or HMR can exceed default chunk wait; reduces ChunkLoadError timeouts.
      if (dev) {
        config.output = { ...config.output, chunkLoadTimeout: 300_000 }
      }
    }

    return config
  },
}

export default nextConfig
