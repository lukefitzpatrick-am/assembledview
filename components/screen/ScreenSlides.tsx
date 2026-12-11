/**
 * Wall screen slides, drawn on a 1920x1080 stage (wall screen discovery).
 * Brand 05b: ink, white and sand grounds in turn, Jakarta 800 headings with
 * one Instrument Serif phrase, lime outcome, sky insight, forest action.
 * D1: counts and names only, never a dollar amount.
 */
import Image from "next/image"
import type { ReactNode } from "react"

import { ScreenImage } from "@/components/screen/ScreenImage"
import { parseDateOnlyString } from "@/lib/dates/civil"
import { formatPercent } from "@/lib/format/money"
import type { ScreenSnapshot } from "@/lib/screen/types"
import { cn } from "@/lib/utils"

export type ScreenGround = "ink" | "white" | "sand"

export type ScreenSlide = { key: string; ground: ScreenGround; source: string; body: ReactNode }

const fmt = new Intl.NumberFormat("en-AU")
const n = (v: number) => fmt.format(v)

function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many
}

function Serif({ children }: { children: ReactNode }) {
  return <em className="font-serif font-normal italic">{children}</em>
}

function Title({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("m-0 max-w-[1400px] text-[84px] font-extrabold leading-[1.02] tracking-[-1px]", className)}>{children}</h2>
}

function Pill({ children, ground }: { children: ReactNode; ground: ScreenGround }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-pill px-[30px] py-3 text-[30px] font-bold",
        ground === "ink" ? "bg-am-panel text-am-white" : ground === "sand" ? "bg-am-white text-am-ink" : "bg-am-sand text-am-ink",
      )}
    >
      {children}
    </span>
  )
}

function Bars({ rows, tone }: { rows: { label: string; value: number }[]; tone: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="grid gap-[22px]">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[360px_1fr_90px] items-center gap-6 text-[32px] font-bold">
          <span className="truncate">{r.label}</span>
          <div className={cn("h-11 rounded-pill", tone)} style={{ width: `${(r.value / max) * 100}%` }} />
          <span className="text-right">{n(r.value)}</span>
        </div>
      ))}
    </div>
  )
}

const DAY = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short" })
const LONG_DAY = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long" })

/** A Melbourne `YYYY-MM-DD` as "11 Dec" (local-midnight Date, no zone shift). */
function formatDay(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? DAY.format(parseDateOnlyString(iso)) : ""
}

function formatLongDay(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? LONG_DAY.format(parseDateOnlyString(iso)) : ""
}

/** "3 hours ago" or "Yesterday", measured from the snapshot build. */
function newsAge(publishedAt: string, builtAt: string): string {
  const hours = Math.floor((Date.parse(builtAt) - Date.parse(publishedAt)) / 3_600_000)
  if (!Number.isFinite(hours)) return ""
  if (hours < 1) return "Just now"
  if (hours < 24) return `${hours} ${plural(hours, "hour", "hours")} ago`
  return hours < 48 ? "Yesterday" : `${Math.floor(hours / 24)} days ago`
}

const PLATFORM_LABEL = { meta: "Meta", tiktok: "TikTok" } as const

/** `creativeBase` is `/api/screen/<link>/creative`: ad previews load through the device link. */
export function buildScreenSlides(s: ScreenSnapshot, creativeBase?: string): ScreenSlide[] {
  const slides: ScreenSlide[] = []

  slides.push({
    key: "opener",
    ground: "ink",
    source: "Published plans in AssembledView",
    body: (
      <>
        <div className="text-[30px] font-bold text-am-muted-on-black">{formatLongDay(s.asOfDate)}</div>
        <Title className="mt-5 text-[96px]">
          This is what we&apos;re <Serif>building</Serif> right now.
        </Title>
        <div className="mt-[90px] grid grid-cols-3 gap-10">
          {[
            { v: s.live.campaigns, l: plural(s.live.campaigns, "campaign live today", "campaigns live today"), lime: true },
            { v: s.upcoming.campaigns, l: "starting in the next 30 days", lime: false },
            { v: s.live.clients, l: plural(s.live.clients, "client in market", "clients in market"), lime: false },
          ].map((t) => (
            <div key={t.l} className="rounded-[28px] bg-am-panel px-12 py-11">
              <div className={cn("text-[150px] font-extrabold leading-[0.9] tracking-[-4px]", t.lime ? "text-am-lime" : "text-am-white")}>
                {n(t.v)}
              </div>
              <div className="mt-5 text-[32px] text-am-muted-on-black">{t.l}</div>
            </div>
          ))}
        </div>
        <div className="absolute right-[120px] top-24 flex items-end gap-4" aria-hidden>
          <span className="block h-[90px] w-[70px] rounded-t-pill bg-am-sky" />
          <span className="block h-[130px] w-[70px] rounded-t-pill bg-am-forest" />
          <span className="block h-[170px] w-[70px] rounded-t-pill bg-am-lime" />
        </div>
      </>
    ),
  })

  if (s.live.campaigns > 0) {
    slides.push({
      key: "live",
      ground: "white",
      source: "Published plans and line items",
      body: (
        <>
          <Title>
            {n(s.live.campaigns)} {plural(s.live.campaigns, "campaign is", "campaigns are")} live <Serif>today</Serif>.
          </Title>
          <div className="mt-[70px] grid grid-cols-[1fr_1.25fr] items-start gap-[100px]">
            <div>
              <div className="text-[300px] font-extrabold leading-[0.85] tracking-[-8px] text-am-forest">{n(s.live.campaigns)}</div>
              <div className="mt-[30px] text-[32px] text-am-muted">
                across {n(s.live.clients)} {plural(s.live.clients, "client", "clients")}
              </div>
              <div className="mt-10 flex max-h-[260px] flex-wrap gap-[14px] overflow-hidden">
                {s.live.clientNames.slice(0, 10).map((c) => (
                  <Pill key={c} ground="white">
                    {c}
                  </Pill>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-[26px] text-[26px] font-bold text-am-muted">Live campaigns by channel</div>
              <Bars rows={s.live.byFamily.slice(0, 7).map((f) => ({ label: f.label, value: f.campaigns }))} tone="bg-am-forest" />
            </div>
          </div>
        </>
      ),
    })
  }

  if (s.upcoming.campaigns > 0) {
    const more = s.upcoming.campaigns - s.upcoming.next.length
    const dots = ["bg-am-sky", "bg-am-forest", "bg-am-forest", "bg-am-lime"]
    slides.push({
      key: "upcoming",
      ground: "sand",
      source: "Published plans, next 30 days",
      body: (
        <>
          <Title>
            {n(s.upcoming.campaigns)} {plural(s.upcoming.campaigns, "campaign goes", "campaigns go")} live in the <Serif>next 30 days</Serif>.
          </Title>
          <div className="relative mt-[120px] h-2 rounded-pill bg-am-context" />
          <div className="-mt-[30px] grid grid-cols-4 gap-9">
            {s.upcoming.next.map((u, i) => (
              <div key={`${u.client}-${u.startDate}-${i}`}>
                <div className={cn("h-[52px] w-[52px] rounded-full border-8 border-am-sand", dots[i] ?? "bg-am-forest")} />
                <div className="mt-[30px] rounded-[28px] bg-am-white px-10 py-9">
                  <div className="text-[30px] font-extrabold text-am-forest">{formatDay(u.startDate)}</div>
                  <div className="mt-[14px] line-clamp-2 text-[38px] font-extrabold leading-[1.1]">{u.client}</div>
                  <div className="mt-2 line-clamp-2 text-[28px] text-am-muted">{u.campaign}</div>
                  <div className="mt-[22px] line-clamp-2 text-[24px] font-bold">{u.families.join(" · ")}</div>
                </div>
              </div>
            ))}
          </div>
          {more > 0 ? <div className="mt-11 text-[28px] text-am-muted">Plus {n(more)} more in the next 30 days.</div> : null}
        </>
      ),
    })
  }

  if (s.publishers.count > 0) {
    const names = s.publishers.names
    const half = Math.ceil(names.length / 2)
    const rows = [names.slice(0, half), names.slice(half)].filter((r) => r.length > 0)
    slides.push({
      key: "publishers",
      ground: "ink",
      source: "Live line items by publisher",
      body: (
        <>
          <Title>
            We&apos;re live with <Serif>{n(s.publishers.count)} {plural(s.publishers.count, "publisher", "publishers")}</Serif> today.
          </Title>
          <div className="mt-[22px] max-w-[1100px] text-[30px] text-am-muted-on-black">From national TV to programmatic screens on the street.</div>
          <div className="-mx-[120px] mt-[120px] grid gap-10 overflow-hidden">
            {rows.map((r, i) => (
              <div
                key={i}
                className={cn(
                  "flex w-max gap-[22px] motion-safe:animate-[screen-marquee_40s_linear_infinite]",
                  i === 1 && "motion-safe:[animation-direction:reverse] motion-safe:[animation-duration:48s]",
                )}
              >
                {[...r, ...r].map((p, j) => (
                  <span key={`${p}-${j}`} className="whitespace-nowrap rounded-pill bg-am-panel px-12 py-[22px] text-[46px] font-bold text-am-white">
                    {p}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </>
      ),
    })
  }

  const p = s.pacing
  if (p && p.live > 0) {
    const onTrackPct = formatPercent((p.onTrack / p.live) * 100, { decimals: 0 })
    const parts = [
      { v: p.onTrack, l: plural(p.onTrack, "campaign on track", "campaigns on track"), tone: "bg-am-forest" },
      { v: p.ahead, l: "ahead of plan", tone: "bg-am-sky" },
      { v: p.behind + p.overPacing, l: "behind or over-pacing, with eyes on them", tone: "bg-am-amber" },
    ]
    slides.push({
      key: "pacing",
      ground: "sand",
      source: `Pacing portfolio, ${formatDay(p.asOfDate)}`,
      body: (
        <>
          <Title>
            {onTrackPct} of live campaigns are <Serif>on track</Serif>.
          </Title>
          <div className="mt-[22px] text-[30px] text-am-muted">Checked against plan every morning at 8am.</div>
          <div className="mt-[90px] flex h-[120px] overflow-hidden rounded-pill bg-am-context">
            {parts.map((x) => (
              <div key={x.l} className={x.tone} style={{ width: `${(x.v / p.live) * 100}%` }} />
            ))}
          </div>
          <div className="mt-[60px] grid grid-cols-3 gap-10">
            {parts.map((x) => (
              <div key={x.l} className="flex items-center gap-7 rounded-[28px] bg-am-white px-11 py-10">
                <span className={cn("h-9 w-9 shrink-0 rounded-full", x.tone)} />
                <div>
                  <div className="text-[90px] font-extrabold leading-none">{n(x.v)}</div>
                  <div className="text-[28px] text-am-muted">{x.l}</div>
                </div>
              </div>
            ))}
          </div>
        </>
      ),
    })
  }

  // Campaign results: the biggest live campaigns, delivered against expected and what they returned (D1: counts only).
  const campaignResults = s.campaignResults?.items ?? []
  if (campaignResults.length > 0) {
    slides.push({
      key: "campaign-results",
      ground: "ink",
      source: `Campaign dashboards, delivery to ${formatDay(s.campaignResults!.asOfDate)}`,
      body: (
        <>
          <Title>
            How our biggest campaigns are <Serif>performing</Serif>.
          </Title>
          <div className={cn("mt-[70px] grid gap-8", campaignResults.length >= 4 ? "grid-cols-4" : campaignResults.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {campaignResults.map((r) => (
              <div key={`${r.client}-${r.campaign}`} className="flex flex-col rounded-[28px] bg-am-panel px-10 py-10 text-am-white">
                <div className="line-clamp-2 text-[36px] font-extrabold leading-[1.1]">{r.client}</div>
                <div className="mt-2 line-clamp-2 min-h-[64px] text-[24px] text-am-muted-on-black">{r.campaign}</div>
                <div className="mt-8 text-[110px] font-extrabold leading-[0.9] tracking-[-3px] text-am-lime">
                  {formatPercent(r.deliveredPct, { decimals: 0 })}
                </div>
                <div className="mt-3 text-[24px] text-am-muted-on-black">
                  delivered against expected, {formatPercent(r.timePct, { decimals: 0 })} of the flight gone
                </div>
                <dl className="mt-9 grid gap-4 text-[26px]">
                  {[
                    { l: "Impressions", v: n(r.impressions) },
                    { l: "Clicks", v: n(r.clicks) },
                    { l: "CTR", v: r.ctr == null ? "None yet" : formatPercent(r.ctr * 100, { decimals: 2 }) },
                    ...(r.videoViews > 0 ? [{ l: "Video views", v: n(r.videoViews) }] : []),
                  ].map((x) => (
                    <div key={x.l} className="flex justify-between gap-4 border-t border-am-muted-on-black/30 pt-4">
                      <dt className="text-am-muted-on-black">{x.l}</dt>
                      <dd className="font-bold">{x.v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </>
      ),
    })
  }

  // Biggest ROAS lifts week on week (campaign report numbers). Ratios only, never dollars (D1).
  const results = s.results?.items ?? []
  if (results.length > 0) {
    slides.push({
      key: "results",
      ground: "white",
      source: `Campaign report ROAS, 7 days to ${formatDay(s.results!.asOfDate)} against the 7 before`,
      body: (
        <>
          <Title>
            Our biggest <Serif>ROAS lifts</Serif> this week.
          </Title>
          <div className={cn("mt-[80px] grid gap-10", results.length === 1 ? "grid-cols-1" : results.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
            {results.map((r) => (
              <div key={`${r.client}-${r.campaign}`} className="rounded-[28px] bg-am-sand px-12 py-11">
                <span className="inline-flex rounded-pill bg-am-lime px-7 py-3 text-[28px] font-bold text-am-ink">
                  Up {formatPercent(r.changePct, { decimals: 0 })}
                </span>
                <div className="mt-8 text-[150px] font-extrabold leading-[0.9] tracking-[-4px] text-am-forest">{r.roas.toFixed(2)}x</div>
                <div className="mt-3 text-[28px] text-am-muted">ROAS, from {r.roasBefore.toFixed(2)}x the week before</div>
                <div className="mt-9 line-clamp-2 text-[40px] font-extrabold leading-[1.1]">{r.client}</div>
                <div className="mt-2 line-clamp-2 text-[28px] text-am-muted">{r.campaign}</div>
              </div>
            ))}
          </div>
        </>
      ),
    })
  }

  // Ads in market: each client's most-seen ad this week, previews through the device link.
  const ads = creativeBase ? (s.creative?.items ?? []) : []
  if (ads.length > 0) {
    slides.push({
      key: "creative",
      ground: "sand",
      source: `Most-seen ads on Meta and TikTok, 7 days to ${formatDay(s.creative!.asOfDate)}`,
      body: (
        <>
          <Title>
            What&apos;s <Serif>in market</Serif> right now.
          </Title>
          <div className={cn("mt-[60px] grid gap-9", ads.length >= 4 ? "grid-cols-4" : ads.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {ads.map((ad, i) => (
              <div key={`${ad.platform}-${ad.creativeKey}`} className="overflow-hidden rounded-[28px] bg-am-white">
                <div className="relative h-[470px] bg-am-context">
                  <ScreenImage
                    src={`${creativeBase}/${i}?d=${encodeURIComponent(s.creative!.asOfDate)}`}
                    alt={`${ad.client} ad`}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="px-9 py-7">
                  <span className="inline-flex rounded-pill bg-am-sky px-5 py-2 text-[22px] font-bold text-am-ink">{PLATFORM_LABEL[ad.platform]}</span>
                  <div className="mt-4 line-clamp-1 text-[34px] font-extrabold leading-[1.1]">{ad.client}</div>
                  <div className="mt-1 line-clamp-1 text-[24px] text-am-muted">{n(ad.impressions)} impressions this week</div>
                </div>
              </div>
            ))}
          </div>
        </>
      ),
    })
  }

  // D4: changes made by people in Google Ads and Meta, last 7 days.
  const o = s.optimisations
  if (o && o.last7Days > 0) {
    const change = o.prior7Days && o.prior7Days > 0 ? ((o.last7Days - o.prior7Days) / o.prior7Days) * 100 : null
    slides.push({
      key: "optimisations",
      ground: "ink",
      source: `Google Ads and Meta change history, 7 days to ${formatDay(o.throughDate)}`,
      body: (
        <>
          <Title>
            {n(o.last7Days)} {plural(o.last7Days, "optimisation", "optimisations")} made by <Serif>our people</Serif> this week.
          </Title>
          <div className="mt-[80px] grid grid-cols-[1fr_1.1fr] items-start gap-[90px]">
            <div className="rounded-[28px] bg-am-panel px-12 py-11">
              <div className="text-[220px] font-extrabold leading-[0.85] tracking-[-6px] text-am-lime">{n(o.last7Days)}</div>
              <div className="mt-6 text-[32px] text-am-muted-on-black">
                across {n(o.accounts)} ad {plural(o.accounts, "account", "accounts")}
                {change == null
                  ? ""
                  : Math.abs(change) < 0.5
                    ? ", level with the week before"
                    : `, ${change > 0 ? "up" : "down"} ${formatPercent(Math.abs(change), { decimals: 0 })} on the week before`}
              </div>
              <div className="mt-10 flex flex-wrap gap-[14px]">
                {o.byPlatform.map((p) => (
                  <Pill key={p.platform} ground="ink">
                    {p.label} {n(p.changes)}
                  </Pill>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-[26px] text-[26px] font-bold text-am-muted-on-black">Busiest accounts</div>
              <Bars rows={o.topAccounts.map((a) => ({ label: a.name, value: a.changes }))} tone="bg-am-forest-light" />
            </div>
          </div>
        </>
      ),
    })
  }

  // Each publisher's lead story with its own standfirst, two to a slide (D5).
  const news = s.news?.items ?? []
  for (let i = 0; i < news.length; i += 2) {
    const pair = news.slice(i, i + 2)
    // Image band on both cards when either story has one, so the pair lines up.
    const withImages = pair.some((p) => p.image)
    slides.push({
      key: `news-${i}`,
      ground: i % 4 === 0 ? "white" : "sand",
      source: `Lead stories from ${pair.map((p) => p.source).join(" and ")}`,
      body: (
        <>
          <Title>
            What the industry is <Serif>talking about</Serif>.
          </Title>
          <div className={cn("grid gap-10", withImages ? "mt-[48px]" : "mt-[70px]", pair.length === 2 ? "grid-cols-2" : "grid-cols-1")}>
            {pair.map((item) => (
              <article
                key={`${item.source}-${item.publishedAt}`}
                className={cn("overflow-hidden rounded-[28px]", i % 4 === 0 ? "bg-am-sand" : "bg-am-white")}
              >
                {withImages ? (
                  <div className="h-[280px] bg-am-context">
                    {item.image ? <ScreenImage src={item.image} alt="" className="h-full w-full object-cover" /> : null}
                  </div>
                ) : null}
                <div className={withImages ? "px-12 py-9" : "px-14 py-12"}>
                  <div className="flex items-center gap-5">
                    <span className="rounded-pill bg-am-sky px-7 py-3 text-[28px] font-bold text-am-ink">{item.source}</span>
                    <span className="text-[26px] text-am-muted">{newsAge(item.publishedAt, s.builtAt)}</span>
                  </div>
                  <h3 className={cn("line-clamp-3 font-extrabold leading-[1.08]", withImages ? "mt-6 text-[44px]" : "mt-8 text-[52px]")}>{item.title}</h3>
                  {item.summary ? (
                    <p className={cn("leading-[1.4] text-am-body", withImages ? "mt-5 line-clamp-2 text-[28px]" : "mt-7 line-clamp-5 text-[32px]")}>
                      {item.summary}
                    </p>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </>
      ),
    })
  }

  // D2: the opportunities module is still in testing, so this holds the place.
  slides.push({
    key: "new-business",
    ground: "ink",
    source: "New business opportunities in AssembledView",
    body: (
      <>
        <Title>
          New business, <Serif>coming soon</Serif>.
        </Title>
        <div className="mt-[22px] max-w-[1200px] text-[34px] text-am-muted-on-black">
          This slide fills itself from the new business pipeline once it&apos;s live in AssembledView.
        </div>
        <div className="absolute bottom-[200px] left-[120px] flex items-center gap-6" aria-hidden>
          {["bg-am-sky", "bg-am-forest", "bg-am-lime"].map((tone, i) => (
            <span key={tone} className="flex items-center gap-6">
              <span className={cn("block h-12 w-12 rounded-full", tone)} />
              {i < 2 ? <span className="block h-2 w-[260px] rounded-pill bg-am-panel" /> : null}
            </span>
          ))}
        </div>
      </>
    ),
  })

  return slides
}

export function ScreenFooter({
  ground,
  source,
  index,
  total,
  updated,
}: {
  ground: ScreenGround
  source: string
  index: number
  total: number
  updated: string
}) {
  const dark = ground === "ink"
  return (
    <div className={cn("absolute bottom-11 left-[120px] right-[120px] flex items-center gap-7 text-[22px]", dark ? "text-am-muted-on-black" : "text-am-muted")}>
      <div className="flex gap-2" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <i
            key={i}
            className={cn(
              "block h-2 w-11 rounded-pill",
              i === index ? (dark ? "bg-am-lime" : "bg-am-forest") : dark ? "bg-am-context-black" : "bg-am-context",
            )}
          />
        ))}
      </div>
      <span className="text-[20px]">{source}</span>
      <span>{updated}</span>
      <Image
        src={dark ? "/brand/logo-inverted-white.png" : "/brand/logo-full-colour.png"}
        alt="Assembled Media"
        width={240}
        height={40}
        className="ml-auto h-10 w-auto"
        priority
      />
    </div>
  )
}
