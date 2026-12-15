/**
 * Creative performance is on for every client dashboard (the
 * creative_performance switch is retired).
 */
import "server-only"

/** The switch is retired: always on (C-721 tidies the callers). */
export async function isCreativePerformanceEnabled(
  _slug: string,
  _env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  return true
}
