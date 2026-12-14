/**
 * Single source for external service base URLs and the public app origin.
 * Defaults match the previous hard-coded literals; override via env.
 */

function readEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim()
  return raw || undefined
}

function withDefault(envName: string, fallback: string): string {
  return readEnv(envName) ?? fallback
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/$/, "")
}

/** ScreenshotOne take endpoint. */
export const SCREENSHOTONE_API_URL = withDefault(
  "SCREENSHOTONE_API_URL",
  "https://api.screenshotone.com/take",
)

/** Fireflies GraphQL API. */
export const FIREFLIES_GRAPHQL_URL = withDefault(
  "FIREFLIES_GRAPHQL_URL",
  "https://api.fireflies.ai/graphql",
)

/** MyHours REST API root (includes /api). */
export const MYHOURS_API_BASE = withDefault(
  "MYHOURS_API_BASE",
  "https://api2.myhours.com/api",
)

/** Microsoft Graph REST root (v1.0). */
export const MS_GRAPH_BASE_URL = withDefault(
  "MS_GRAPH_BASE_URL",
  "https://graph.microsoft.com/v1.0",
)

/**
 * Entra ID login host root (no tenant). Callers append `/{tenant}/oauth2/v2.0/token`.
 */
export const MS_LOGIN_BASE_URL = withDefault(
  "MS_LOGIN_BASE_URL",
  "https://login.microsoftonline.com",
)

/** SharePoint tenant host for client sites (/sites/cli-<id>). */
export const SHAREPOINT_HOST = withDefault("SHAREPOINT_HOST", "assembledmedia.sharepoint.com")

/** Where a person removes an app's Microsoft 365 permission (My Apps). */
export const M365_MY_APPS_URL = withDefault("M365_MY_APPS_URL", "https://myapps.microsoft.com")

/** Teams web origin that Codex stores Teams message links under. */
export const TEAMS_WEB_ORIGIN = withDefault("TEAMS_WEB_ORIGIN", "https://teams.microsoft.com")

/** Default client-credentials scope for Graph. */
export const MS_GRAPH_SCOPE = withDefault(
  "MS_GRAPH_SCOPE",
  "https://graph.microsoft.com/.default",
)

/** Xero OAuth token endpoint. */
export const XERO_IDENTITY_URL = withDefault(
  "XERO_IDENTITY_URL",
  "https://identity.xero.com/connect/token",
)

/** Xero Accounting API root. */
export const XERO_API_BASE = withDefault(
  "XERO_API_BASE",
  "https://api.xero.com/api.xro/2.0",
)

/** Xero classic UI host (go.xero.com). */
export const XERO_APP_BASE = withDefault("XERO_APP_BASE", "https://go.xero.com")

/** Facebook Graph CDN (page avatars). */
export const FACEBOOK_GRAPH_URL = withDefault(
  "FACEBOOK_GRAPH_URL",
  "https://graph.facebook.com",
)

/**
 * Wall screen industry news feeds (wall screen D5): each publisher's lead
 * story. Fixed list, so the fetch never follows a user-supplied URL. Mi3 and
 * AdNews publish no working RSS feed, so they are left out (Luke, 11 Dec 2026).
 */
export const SCREEN_NEWS_FEEDS = [
  { source: "B&T", url: "https://www.bandt.com.au/feed/" },
  { source: "Mumbrella", url: "https://mumbrella.com.au/feed" },
] as const

/** Public asset host for the saving-modal GIF. */
export const APP_ASSET_BASE_URL = withDefault(
  "APP_ASSET_BASE_URL",
  "https://hebbkx1anhila5yf.public.blob.vercel-storage.com",
)

/** Public Vercel Blob host for the assembled brand kit (logos and photos). */
export const BRAND_ASSET_BASE_URL = withDefault(
  "BRAND_ASSET_BASE_URL",
  "https://rzpuygzq2ull7c9x.public.blob.vercel-storage.com",
)

/** In-memory blob store URL prefix (ingest tests / memory mode). */
export const MEMORY_BLOB_BASE_URL = withDefault(
  "MEMORY_BLOB_BASE_URL",
  "https://blob.test",
)

/**
 * Vercel Blob API that browser uploads go to (`upload` from `@vercel/blob/client`).
 * The browser SDK reads the same env name, so the CSP `connect-src` follows it.
 */
export const VERCEL_BLOB_API_URL = withDefault(
  "NEXT_PUBLIC_VERCEL_BLOB_API_URL",
  "https://vercel.com/api/blob",
)

/**
 * Public origin for redirects, self-fetch, and signed frame URLs.
 * Order: NEXT_PUBLIC_APP_URL → AUTH0_BASE_URL → VERCEL_URL → localhost:3000 (dev only).
 */
export function resolvePublicOrigin(): string {
  const appUrl = readEnv("NEXT_PUBLIC_APP_URL")
  if (appUrl) return stripTrailingSlash(appUrl)

  const auth0 = readEnv("AUTH0_BASE_URL")
  if (auth0) return stripTrailingSlash(auth0)

  const vercel = readEnv("VERCEL_URL")
  if (vercel) {
    const withProtocol = /^https?:\/\//i.test(vercel) ? vercel : `https://${vercel}`
    return stripTrailingSlash(withProtocol)
  }

  if (process.env.NODE_ENV !== "production") {
    return "http://localhost:3000"
  }

  throw new Error(
    "resolvePublicOrigin: set NEXT_PUBLIC_APP_URL, AUTH0_BASE_URL, or VERCEL_URL",
  )
}

/** Placeholder Blob store origin that creative pathnames resolve against (never fetched; not env-overridable). */
export const BLOB_PATH_RESOLVE_BASE = "https://store.private.blob.vercel-storage.com/"

/** Google Tag Manager (lib/analytics/gtm.ts) and the browser origins it and Clarity need (lib/security/headers.ts). */
export const GTM_ORIGIN = "https://www.googletagmanager.com"
/** Clarity's collect hosts, as its CSP page lists them ([a-z].clarity.ms and c.bing.com). */
export const CLARITY_CONNECT_SOURCES = ["https://*.clarity.ms", "https://c.bing.com"]
/** GTM preview mode (Tag Assistant) stylesheets and fonts. */
export const GTM_PREVIEW_STYLE_SOURCES = [GTM_ORIGIN, "https://tagmanager.google.com", "https://fonts.googleapis.com"]
export const GTM_PREVIEW_FONT_SOURCE = "https://fonts.gstatic.com"
