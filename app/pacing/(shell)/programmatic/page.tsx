import { redirect } from "next/navigation"
import { oldPacingRedirect } from "@/lib/pacing/lines/oldPacingRoutes"

/** Retired view (pacing redesign). Old links land on the view that replaced it. */
export default async function OldPacingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  redirect(oldPacingRedirect("programmatic", await searchParams))
}
