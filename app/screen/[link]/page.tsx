import { notFound } from "next/navigation"

import { WallScreen } from "@/components/screen/WallScreen"
import { isFeatureOn } from "@/lib/features/server"
import { latestSnapshot, resolveScreenLink } from "@/lib/screen/store.server"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export const metadata = {
  title: "Wall screen",
  robots: { index: false, follow: false },
}

/**
 * The office wall screen (wall screen D6). No sign-in: the signed device link
 * in the path is checked here (resolveScreenLink) and again on every feed
 * poll. A bad, revoked or expired link, or the switch off, is a 404.
 */
export default async function WallScreenPage({ params }: { params: Promise<{ link: string }> }) {
  const { link } = await params
  if (!(await isFeatureOn("wall_screen"))) notFound()
  if (!(await resolveScreenLink(link))) notFound()
  const snapshot = await latestSnapshot().catch((err: unknown) => {
    console.error("[screen] snapshot read failed", err)
    return null
  })
  return <WallScreen token={link} initial={snapshot} />
}
