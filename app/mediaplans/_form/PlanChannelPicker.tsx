"use client"

import { useMemo } from "react"
import { Controller, useWatch, type UseFormReturn } from "react-hook-form"

import { MediaTypeChipRow } from "@/components/mediaplans/MediaTypeChipRow"
import { Field } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"

import { getMediaTypeAccentColor, PlanStepHeading } from "./planFormChrome"
import { PLAN_CHANNEL_FORM_FLAG } from "./planChannels"
import type { PlanFormValues } from "./usePlanForm"

/**
 * Step 02's channel picker for both plan pages (S3 A2.2): the heading, a
 * chip per channel that is on (scrolls to its container), and the switch
 * grid in the add popover. The page keeps the section frame and the
 * containers below it.
 */

type ChannelFlag = (typeof PLAN_CHANNEL_FORM_FLAG)[keyof typeof PLAN_CHANNEL_FORM_FLAG]
const CHANNEL_FLAGS = new Set<string>(Object.values(PLAN_CHANNEL_FORM_FLAG))

export function PlanChannelPicker(props: {
  form: UseFormReturn<PlanFormValues>
  /** The page's channel list, in its order (a non-channel entry such as Fixed fee is skipped). */
  channels: ReadonlyArray<{ name: string; label: string }>
  /** Runs after a channel is switched on (edit: the partial MBA notice). */
  onChannelEnabled?: (flag: ChannelFlag) => void
}) {
  const { form } = props
  // Stable arrays: useWatch resubscribes whenever `name` changes identity.
  const channels = useMemo(
    () => props.channels.filter((c): c is { name: ChannelFlag; label: string } => CHANNEL_FLAGS.has(c.name)),
    [props.channels]
  )
  const names = useMemo(() => channels.map((c) => c.name), [channels])
  const values = useWatch({ control: form.control, name: names })
  const chips = channels
    .filter((_, i) => Boolean(values[i]))
    .map((c) => ({ id: c.name, label: c.label, targetId: `media-section-${c.name}` }))

  return (
    <>
      <PlanStepHeading step="channel-allocation" description="Select channel families and build the active media line items in one continuous flow." />
      <MediaTypeChipRow chips={chips}>
        <div className="grid min-h-0 w-full grid-cols-2 content-start gap-2 md:grid-cols-3">
          {channels.map((medium) => {
            const accentColor = getMediaTypeAccentColor(medium.name)
            return (
              <div key={medium.name} className="flex items-center gap-3 rounded-card border border-border bg-card px-3 py-2 shadow-e0">
                <span
                  className="h-8 w-1.5 shrink-0 rounded-pill"
                  style={accentColor ? { backgroundColor: accentColor } : undefined}
                  aria-hidden="true"
                />
                <Controller
                  control={form.control}
                  name={medium.name}
                  render={({ field }) => (
                    <Field label={medium.label} orientation="horizontal" className="min-w-0 flex-1">
                      {(controlProps) => (
                        <Switch
                          {...controlProps}
                          className="shrink-0"
                          checked={!!field.value}
                          onCheckedChange={(checked) => {
                            const next = Boolean(checked)
                            if (next === Boolean(field.value)) return
                            field.onChange(next)
                            if (next) props.onChannelEnabled?.(medium.name)
                          }}
                          onBlur={field.onBlur}
                          disabled={field.disabled}
                          ref={field.ref}
                        />
                      )}
                    </Field>
                  )}
                />
              </div>
            )
          })}
        </div>
      </MediaTypeChipRow>
    </>
  )
}
