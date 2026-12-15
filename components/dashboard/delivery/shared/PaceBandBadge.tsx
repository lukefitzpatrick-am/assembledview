import { ArrowDown, ArrowUp, CheckCircle2, CircleSlash, Info, TriangleAlert } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import type { Tone } from "@/lib/design/status"
import {
  PACE_WORD,
  SPEND_SOURCE_TIP,
  SPEND_SOURCE_WORD,
  type ExpectedPaceBand,
} from "@/lib/delivery/clientPace"
import { cn } from "@/lib/utils"

/** Pacing's word, icon and colour (design guide section 5). Ahead is amber, over pacing is coral. */
const BAND_META: Record<ExpectedPaceBand, { tone: Tone; icon: LucideIcon }> = {
  "on-track": { tone: "action", icon: CheckCircle2 },
  behind: { tone: "attention", icon: ArrowDown },
  ahead: { tone: "attention", icon: ArrowUp },
  "over-pacing": { tone: "critical", icon: TriangleAlert },
  "no-data": { tone: "neutral", icon: CircleSlash },
}

/** Text colour for a percent of expected that carries status. */
export const BAND_TEXT: Record<ExpectedPaceBand, string> = {
  "on-track": "text-tone-action-fg",
  behind: "text-tone-attention-fg",
  ahead: "text-tone-attention-fg",
  "over-pacing": "text-tone-critical-fg",
  "no-data": "text-muted-foreground",
}

export function PaceBandBadge({ band, className }: { band: ExpectedPaceBand; className?: string }) {
  const { tone, icon: Icon } = BAND_META[band]
  return (
    <Badge variant={tone} size="sm" className={cn("shrink-0 gap-1", className)} data-pace-band={band}>
      <Icon aria-hidden className="h-3 w-3" />
      {PACE_WORD[band]}
    </Badge>
  )
}

/** Q485: "Estimated", "As booked" or "Spend not reported", with a short tip. */
export function SpendSourceNote({
  source,
  tip,
  className,
}: {
  source: keyof typeof SPEND_SOURCE_WORD
  /** The card's own explanation (e.g. how much assumed spend it holds), else the standard tip. */
  tip?: string
  className?: string
}) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className={cn(
              "inline-flex cursor-help items-center gap-1 text-[11px] text-muted-foreground underline-offset-2 hover:underline",
              className,
            )}
            data-spend-source={source}
          >
            {SPEND_SOURCE_WORD[source]}
            <Info aria-hidden className="h-3 w-3" />
            <span className="sr-only">. {tip ?? SPEND_SOURCE_TIP[source]}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{tip ?? SPEND_SOURCE_TIP[source]}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

/**
 * Bullet bar (Pacing design guide section 3): track = planned total, fill =
 * delivered, black tick = expected, light zone = 90 to 110% of expected.
 * Q481: the fill takes the channel's media type colour; status is on the pill.
 */
export function BulletBar({
  delivered,
  expected,
  planned,
  colour,
  label,
  width = 200,
}: {
  delivered: number | null
  expected: number
  planned: number
  colour: string
  label: string
  width?: number
}) {
  const h = 16
  const max = Math.max(planned, expected * 1.1, delivered ?? 0, 1)
  const x = (v: number) => (Math.max(0, Math.min(max, v)) / max) * width
  return (
    <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={label} className="block w-full max-w-[200px]">
      <rect x={0} y={h / 2 - 5} width={width} height={10} rx={5} className="fill-muted" />
      {expected > 0 ? (
        <rect x={x(expected * 0.9)} y={h / 2 - 5} width={Math.max(0, x(expected * 1.1) - x(expected * 0.9))} height={10} className="fill-tone-action-bg" />
      ) : null}
      {delivered != null && delivered > 0 ? (
        <rect x={0} y={h / 2 - 3} width={Math.max(2, x(delivered))} height={6} rx={3} style={{ fill: colour }} />
      ) : null}
      {expected > 0 ? <rect x={x(expected) - 1} y={0} width={2} height={h} className="fill-foreground" /> : null}
    </svg>
  )
}
