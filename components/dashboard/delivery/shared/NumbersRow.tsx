import { Check, X } from "lucide-react"
import { cardPct, cardsPace, groupMetrics, isSpendCard, type ExpectedPaceBand, type MetricGroup } from "@/lib/delivery/clientPace"
import { cn } from "@/lib/utils"
import { BAND_TEXT, BulletBar, SpendSourceNote } from "./PaceBandBadge"
import { visibleKpiTiles } from "./KpiBand"
import type { KpiTileProps } from "./KpiTile"
import type { ProgressCardProps } from "./ProgressCard"

const GROUP_NAME: Record<MetricGroup, string> = {
  spend: "Spend",
  impressions: "Impressions",
  clicks: "Clicks",
  views: "Views",
  conversions: "Conversions",
  plays: "Plays",
  other: "Other figures",
}

/** "Spend delivery" reads "Spend"; source words move to a note (Q485). Other cards keep their noun. */
function shortTitle(card: ProgressCardProps): string {
  if (isSpendCard(card)) return "Spend"
  return card.title.replace(/\s+delivery$/i, "")
}

function ProgressCell({
  card,
  index,
  colour,
  band,
  note,
}: {
  card: ProgressCardProps
  index: number
  colour: string
  /** Set on the one cell the status is judged on. Other cells show their percent in ink (Q486). */
  band: ExpectedPaceBand | null
  note: "estimated" | "as-booked" | "not-reported" | null
}) {
  const pct = cardPct(card)
  const expected = card.expected ?? 0
  const notReported = note === "not-reported"
  return (
    <div className="min-w-[200px] flex-[2_1_0%] space-y-2 py-3 pr-4" data-numbers-cell={index}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{shortTitle(card)}</p>
          <p className="text-xl font-semibold tabular-nums text-foreground">{notReported ? "Not reported" : card.value}</p>
          {note ? <SpendSourceNote source={note} tip={card.titleTooltip} /> : null}
        </div>
        {notReported ? null : (
          <div className="text-right" data-pct-of-expected>
            <p className={cn("text-3xl font-bold leading-none tabular-nums", band ? BAND_TEXT[band] : "text-foreground")}>
              {pct == null ? "—" : `${Math.round(pct)}%`}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">of expected to date</p>
          </div>
        )}
      </div>
      {notReported ? null : (
        <BulletBar
          delivered={pct == null ? null : (expected * pct) / 100}
          expected={expected}
          planned={card.plannedTotal ?? expected}
          colour={colour}
          label={`${shortTitle(card)}: ${pct == null ? "no expected figure" : `${Math.round(pct)}% of expected`}.`}
        />
      )}
      <p className="text-[11px] text-muted-foreground">{card.detail}</p>
    </div>
  )
}

const KPI_WORD: Record<"on-track" | "ahead" | "behind", { word: string; good: boolean }> = {
  "on-track": { word: "On target", good: true },
  ahead: { word: "Better than target", good: true },
  behind: { word: "Off target", good: false },
}

function KpiCell({ tile }: { tile: KpiTileProps }) {
  const verdict = tile.expected && tile.status && tile.status !== "no-data" ? KPI_WORD[tile.status] : null
  return (
    <div className="min-w-[96px] flex-1 space-y-1 py-3 pr-4" data-kpi-cell={tile.label}>
      <p className="text-xs text-muted-foreground">{tile.label}</p>
      <p className="text-xl font-semibold tabular-nums text-foreground">{tile.value}</p>
      {verdict ? (
        <p className={cn("inline-flex items-center gap-1 text-xs", verdict.good ? "text-tone-action-fg" : "text-tone-critical-fg")}>
          {verdict.good ? <Check aria-hidden className="h-3 w-3" /> : <X aria-hidden className="h-3 w-3" />}
          {verdict.word}
        </p>
      ) : null}
      {tile.expected ? <p className="text-[11px] tabular-nums text-muted-foreground">Target {tile.expected}</p> : null}
      {tile.caption ? <p className="text-[11px] text-muted-foreground">{tile.caption}</p> : null}
    </div>
  )
}

/**
 * Q481: one row of numbers split by thin rules, no cards. Spend and delivery
 * carry a large percent of expected (100% is on track for today) and a
 * bullet bar in the media type colour. KPI figures follow.
 */
export function NumbersRow({
  cards,
  tiles,
  colour,
  partnerFile,
}: {
  cards: readonly ProgressCardProps[]
  tiles: readonly KpiTileProps[]
  colour: string
  partnerFile?: boolean
}) {
  const pace = cardsPace(cards, { partnerFile })
  const weight = (list: readonly Item[]) => list.reduce((sum, item) => sum + (item.kind === "card" ? 2 : 1), 0)
  type Item = { kind: "card"; card: ProgressCardProps; index: number } | { kind: "tile"; tile: KpiTileProps }
  const items: Item[] = [
    ...cards.map((card, index): Item => ({ kind: "card", card, index })),
    ...visibleKpiTiles(tiles).map((tile): Item => ({ kind: "tile", tile })),
  ]
  // Like figures sit together (Clicks, CTR, CPC; Conversions, CVR, CPA; ...), split by a rule between sets.
  const sets = groupMetrics(items, (item) => (item.kind === "card" ? shortTitle(item.card) : item.tile.label))
  return (
    <div className="overflow-hidden border-y border-border">
      {/* Every set has a left rule; the negative margin (pixels, to match the pixel padding) hides the rule and gap of the first set on each line. */}
      <div className="-ml-[17px] flex flex-wrap">
        {sets.map((set) => (
          <div
            key={set.group}
            role="group"
            aria-label={GROUP_NAME[set.group]}
            data-metric-group={set.group}
            className="flex min-w-0 border-l border-border pl-[16px]"
            // A set grows with what it holds (a progress card counts as two), so its figures stay on one line.
            style={{ flex: `${weight(set.items)} 1 ${weight(set.items) * 120}px` }}
          >
            {set.items.map((item) =>
              item.kind === "card" ? (
                <ProgressCell
                  key={`${item.card.title}-${item.index}`}
                  card={item.card}
                  index={item.index}
                  colour={colour}
                  band={item.index === pace.statusIndex ? pace.band : null}
                  note={item.index === pace.spendIndex ? pace.source : null}
                />
              ) : (
                <KpiCell key={item.tile.label} tile={item.tile} />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Summary chips (programmatic with mixed units) as plain figures in the same row style. */
export function ChipsRow({ chips }: { chips: ReadonlyArray<{ label: string; value: string; caption?: string }> }) {
  if (chips.length === 0) return null
  return (
    <div className="flex flex-wrap border-y border-border">
      {chips.map((chip, index) => (
        <div
          key={chip.label}
          className={cn("min-w-[140px] flex-1 space-y-1 py-3 pr-4", index > 0 && "border-l border-border pl-4")}
        >
          <p className="text-xs text-muted-foreground">{chip.label}</p>
          <p className="text-xl font-semibold tabular-nums text-foreground">{chip.value}</p>
          {chip.caption ? <p className="text-[11px] text-muted-foreground">{chip.caption}</p> : null}
        </div>
      ))}
    </div>
  )
}
