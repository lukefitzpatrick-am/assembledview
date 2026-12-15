"use client"

/**
 * Whose tasks the list shows (B42, Codex redesign Q618-619): Assigned to me,
 * Assigned by me, Following or Everyone, as one segmented control. Picking
 * one replaces My tasks, My week, the assignee and Unassigned. Saved views
 * keep it (`?mywork=`, Everyone is `all=1`). Presentational (render-tested).
 */
import { Segmented, SegmentedItem } from "@/components/ui/segmented"
import { MY_WORK_TAB_LABELS, MY_WORK_TABS, type MyWorkTab } from "@/lib/codex/queryHelpers"

export type WhoChoice = MyWorkTab | "everyone"

export function MyWorkTabs({
  value,
  onChange,
}: {
  /** Null: an older filter (My tasks or one person) that none of the four covers. */
  value: WhoChoice | null
  onChange: (choice: WhoChoice) => void
}) {
  return (
    <Segmented
      value={value ?? ""}
      onValueChange={(next) => {
        if (next) onChange(next as WhoChoice)
      }}
      aria-label="Whose tasks"
    >
      {MY_WORK_TABS.map((tab) => (
        <SegmentedItem key={tab} value={tab}>
          {MY_WORK_TAB_LABELS[tab]}
        </SegmentedItem>
      ))}
      <SegmentedItem value="everyone">Everyone</SegmentedItem>
    </Segmented>
  )
}
