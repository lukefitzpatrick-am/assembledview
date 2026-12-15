/**
 * Google Tag Manager. It loads on every page for everyone on the production
 * deploy, like on any site; what runs inside it is set in GTM. Previews and
 * localhost don't load it, so they add no visits.
 * Docs: docs/brain/SECURITY-HEADERS.md (Google Tag Manager).
 */

/** The container id is public (it ships in every page), so it is not an env var. */
export const GTM_CONTAINER_ID = "GTM-MXWKBM78"

export function gtmContainerFor(env: Record<string, string | undefined> = process.env): string | null {
  return env.VERCEL_ENV === "production" ? GTM_CONTAINER_ID : null
}
