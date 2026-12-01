import { lookup as dnsLookup } from "node:dns/promises"

/** Plain HTTP fetch for Site Watch (brief 5.2): browser-like agent, 30 second timeout, no browser. */
const SITE_WATCH_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 AssembledSiteWatch/1.0"

/** Bodies over this are cut; a page this big is not a marketing page. */
const MAX_BODY_BYTES = 5_000_000
/** Only these content types are read; a PDF or image in a sitemap gets an empty body. */
const TEXT_TYPE = /^(text\/|application\/(xhtml\+xml|xml|rss\+xml|atom\+xml|json|ld\+json|javascript)|$)/i

export type Fetched =
  | { ok: true; status: number; finalUrl: string; headers: Headers; body: string }
  | { ok: false; error: string }

export type FetchUrl = (url: string) => Promise<Fetched>

/** Every address a host name resolves to (dns.lookup with all: true). */
export type LookupAll = (host: string) => Promise<{ address: string; family: number }[]>

/** Redirects are followed by hand so each hop is checked before it is fetched. */
const MAX_HOPS = 5

function v4Private(ip: string): boolean {
  const p = ip.split(".").map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = p
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && p[2] === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    // documentation ranges: never a real site
    (a === 192 && b === 0 && p[2] === 2) ||
    (a === 198 && b === 51 && p[2] === 100) ||
    (a === 203 && b === 0 && p[2] === 113)
  )
}

/** True for loopback, private, link-local, CGNAT, reserved and multicast addresses, v4 or v6 (mapped forms included). */
export function isPrivateIp(ip: string): boolean {
  const h = ip.replace(/^\[|\]$/g, "").toLowerCase()
  if (!h.includes(":")) return v4Private(h)
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return v4Private(mapped[1])
  // ::, ::1, IPv4-mapped/translated (hex form), unique local, link-local, multicast, NAT64, site-local
  // ::, ::1, IPv4-compatible and mapped (any hex form), NAT64, 6to4, documentation, unique local, link-local, site-local, multicast
  return /^(::|0:|64:ff9b:|2002:|2001:db8:|f[cd]|fe[89a-f]|ff)/.test(h)
}

/**
 * Refuses loopback, private and link-local destinations written as a host
 * name or literal IP. A public name that resolves privately is caught by the
 * DNS check in `makeFetchUrl`.
 */
export function isPublicUrl(url: string): boolean {
  let host: string
  try {
    const u = new URL(url)
    if (u.protocol !== "http:" && u.protocol !== "https:") return false
    host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "")
  } catch {
    return false
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal") || (!host.includes(".") && !host.includes(":"))) return false
  if (host.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return !isPrivateIp(host)
  return true
}

/** The public checks for one hop: host text, then every DNS answer. Null when allowed, else the refusal. */
async function refusal(url: string, lookup: LookupAll): Promise<string | null> {
  if (!isPublicUrl(url)) return "refused: not a public address"
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "")
  if (host.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null
  const answers = await lookup(host)
  if (answers.length === 0 || answers.some((a) => isPrivateIp(a.address))) return "refused: not a public address"
  return null
}

/** The URL as fetch reports it (`res.url`): parsed, encoded, fragment dropped. */
function withoutHash(raw: string): string {
  const u = new URL(raw)
  u.hash = ""
  return u.toString()
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return ""
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < MAX_BODY_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.byteLength
  }
  await reader.cancel().catch(() => {})
  // Postgres text cannot hold NUL.
  return Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString("utf8").replace(/\0/g, "")
}

/**
 * Site Watch fetch. Redirects are followed by hand (at most MAX_HOPS) and
 * every hop is checked by host text and DNS before it is fetched. Residual:
 * the fetch resolves the name again, so a name that changes its answer
 * between the check and the connect (DNS rebinding) is not caught; the
 * sites are an admin-kept list.
 */
export function makeFetchUrl(deps: { fetch: typeof fetch; lookup: LookupAll; timeoutMs?: number }): FetchUrl {
  return async (startUrl) => {
    // One budget for every lookup and hop: callers plan on a fetch taking at most 30 s.
    const signal = AbortSignal.timeout(deps.timeoutMs ?? 30_000)
    const timedOut = new Promise<never>((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
    )
    timedOut.catch(() => {})
    if (!isPublicUrl(startUrl)) return { ok: false, error: "refused: not a public address" }
    try {
      let url = withoutHash(startUrl)
      for (let hop = 0; hop <= MAX_HOPS; hop++) {
        const refused = await Promise.race([refusal(url, deps.lookup), timedOut])
        if (refused) return { ok: false, error: hop === 0 ? refused : "refused: redirected to a non-public address" }
        const res = await deps.fetch(url, {
          redirect: "manual",
          signal,
          headers: { "user-agent": SITE_WATCH_USER_AGENT, "accept-language": "en-AU,en;q=0.9" },
        })
        const location = res.headers.get("location")
        if (res.status >= 300 && res.status < 400 && location) {
          await res.body?.cancel().catch(() => {})
          url = withoutHash(new URL(location, url).toString())
          continue
        }
        const textual = TEXT_TYPE.test(res.headers.get("content-type") ?? "")
        const body = textual ? await readCapped(res) : (await res.body?.cancel().catch(() => {}), "")
        return { ok: true, status: res.status, finalUrl: url, headers: res.headers, body }
      }
      return { ok: false, error: `refused: more than ${MAX_HOPS} redirects` }
    } catch (err) {
      const e = err as Error & { code?: string; cause?: { code?: string } }
      return { ok: false, error: (e.name === "TimeoutError" ? "timed out after 30s" : e.code ?? e.cause?.code ?? e.message).slice(0, 200) }
    }
  }
}

export const fetchUrl: FetchUrl = makeFetchUrl({
  fetch: (input, init) => fetch(input, init),
  lookup: (host) => dnsLookup(host, { all: true, verbatim: true }),
})

/** True for an HTML page (or a response with no content type). */
export function isHtml(f: Fetched): boolean {
  return f.ok && /^(text\/html|application\/xhtml\+xml|$)/i.test(f.headers.get("content-type") ?? "")
}

/**
 * Bot protection, not a real page: a 401/403/429/503 with a challenge
 * signal (Cloudflare `cf-mitigated`, a DataDome header, or a challenge page
 * body). An edge header alone is not enough: a real origin outage behind
 * Cloudflare must still raise its change. Such pages keep their snapshot.
 */
export function looksBlocked(f: Fetched): boolean {
  if (!f.ok || ![401, 403, 429, 503].includes(f.status)) return false
  return (
    /challenge/i.test(f.headers.get("cf-mitigated") ?? "") ||
    f.headers.has("x-datadome") ||
    /cf-chl|challenge-platform|just a moment\.\.\.|attention required! \| cloudflare|captcha-delivery|_incapsula_resource|access denied.{0,200}reference #/is.test(f.body.slice(0, 20_000))
  )
}
