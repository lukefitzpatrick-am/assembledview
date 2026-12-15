/** The plan_drafts switch is retired: always on (C-721 tidies the callers). */
import "server-only"

export async function isPlanDraftsEnabledServer(): Promise<boolean> {
  return true
}
