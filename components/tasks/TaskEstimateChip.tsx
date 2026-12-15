import { Badge } from "@/components/ui/badge"
import { effectiveEstimate } from "@/lib/codex/estimateDefaults"
import { formatMinutesAsEstimate } from "@/lib/codex/estimateParse"

/**
 * A task's estimate. With `withDefault`, a task with none shows the default
 * for its type in grey as "est." (Q673).
 */
export function TaskEstimateChip({
  minutes,
  category,
  withDefault = false,
}: {
  minutes: number | null | undefined
  category?: string | null
  withDefault?: boolean
}) {
  const shown = withDefault ? effectiveEstimate({ estimated_minutes: minutes, category }) : null
  const label = formatMinutesAsEstimate(shown ? shown.minutes : minutes)
  if (!label) return null
  if (shown?.isDefault) {
    return (
      <Badge
        variant="outline"
        size="sm"
        className="num border-dashed font-normal text-muted-foreground"
        title="No estimate set. Counted at the usual time for this type of task."
      >
        {label} est.
      </Badge>
    )
  }
  return (
    <Badge variant="outline" size="sm" className="num font-normal">
      {label}
    </Badge>
  )
}
