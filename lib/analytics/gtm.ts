/**
 * Google Tag Manager (Clarity runs inside it). Its only gate: GTM loads for
 * admins, outside a client view, on the production deploy. Clients, client
 * views, anyone with no session (the login flow included), previews and
 * localhost never load it. Docs: docs/brain/SECURITY-HEADERS.md (Google Tag Manager).
 */
import type { UserRole } from "@/lib/rbac"

/** The container id is public (it ships in every page that loads it), so it is not an env var. */
export const GTM_CONTAINER_ID = "GTM-MXWKBM78"

export function gtmContainerFor(
  { roles, inClientView }: { roles: UserRole[] | null; inClientView: boolean },
  env: Record<string, string | undefined> = process.env,
): string | null {
  if (env.VERCEL_ENV !== "production") return null
  if (inClientView || !roles?.includes("admin") || roles.includes("client")) return null
  return GTM_CONTAINER_ID
}
