/**
 * Files a campaign's held brief files into 01. Brief, one file per call, and
 * calls again while the server says there is more. Used by the campaign page
 * and after a person links a channel (phase B). Browser only.
 */
export async function fileHeldBriefs(mba: string, retryFailed = false): Promise<{ failed: number; error: string | null }> {
  let failed = 0
  for (let i = 0; i < 12; i++) {
    const res = await fetch("/api/campaigns/setup/briefs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mba, file: true, retry: retryFailed && i === 0 }),
    }).catch(() => null)
    const b = ((await res?.json().catch(() => null)) ?? {}) as { error?: string; failed?: number; more?: boolean }
    if (!res?.ok) return { failed, error: b.error ?? "The brief could not be filed." }
    failed += b.failed ?? 0
    if (!b.more) break
  }
  return { failed, error: null }
}
