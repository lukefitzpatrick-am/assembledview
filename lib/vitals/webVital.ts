/** H4 A: one Core Web Vitals sample as /api/vitals logs it. Anything else is refused. */
export type WebVital = { name: string; value: number; rating: string; path: string; navigationType: string }

const NAMES = new Set(["CLS", "FCP", "FID", "INP", "LCP", "TTFB"])
const RATINGS = new Set(["good", "needs-improvement", "poor"])

export function parseWebVital(raw: unknown): WebVital | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  const value = Number(r.value)
  if (typeof r.name !== "string" || !NAMES.has(r.name) || !Number.isFinite(value) || value < 0) return null
  const rating = typeof r.rating === "string" && RATINGS.has(r.rating) ? r.rating : "unknown"
  // The path only, never a query string (it can carry ids or search text).
  const path = typeof r.path === "string" ? r.path.split(/[?#]/)[0]!.slice(0, 200) : ""
  if (!path.startsWith("/")) return null
  const navigationType = typeof r.navigationType === "string" ? r.navigationType.slice(0, 20) : ""
  return { name: r.name, value: Math.round(value * 1000) / 1000, rating, path, navigationType }
}
