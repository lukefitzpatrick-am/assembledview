import { redirect } from "next/navigation"

import { pageMetadata } from "@/lib/nav/routeManifest"

export const metadata = pageMetadata("/new-business/opportunities")
export const dynamic = "force-dynamic"

/** Q383 (Luke 14 Dec 2026): Opportunities is part of the one New business page now. */
export default function OpportunitiesPage() {
  redirect("/new-business")
}
