import { createHash, timingSafeEqual } from "node:crypto"

/** Constant-time string compare (I1): both sides are hashed first, so lengths never leak or throw. */
export function secretsEqual(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b) && given.length === expected.length
}

/**
 * Vercel cron and manual job auth: set `CRON_SECRET` and send either
 * `x-cron-secret: <secret>` or `Authorization: Bearer <secret>`.
 */
export function assertCronSecret(request: Pick<Request, "headers">): boolean {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return false
  const h = request.headers.get("x-cron-secret")?.trim()
  if (h && secretsEqual(h, secret)) return true
  const auth = request.headers.get("authorization")?.trim()
  return !!auth && secretsEqual(auth, `Bearer ${secret}`)
}
