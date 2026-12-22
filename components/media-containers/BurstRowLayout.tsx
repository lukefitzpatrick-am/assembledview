"use client"

import { useId, type ReactNode } from "react"
import { useController, type Control, type FieldPath, type FieldValues } from "react-hook-form"
import { EndDateOrderMessage } from "@/components/mediaplan/EndDateOrderMessage"
import { Card, CardContent } from "@/components/ui/card"
import { DateRangeField, type DateRangeFieldProps } from "@/components/ui/date-range-field"
import { FormLabel } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import {
  MP_BURST_CARD,
  MP_BURST_CARD_CONTENT,
  MP_BURST_DATE_RANGE,
  MP_BURST_FIELD_LABEL,
  MP_BURST_GRID_7,
  MP_BURST_LABEL_COLUMN,
  MP_BURST_LABEL_HEADING,
  MP_BURST_READONLY_CELL,
  MP_BURST_READONLY_INPUT,
  MP_BURST_ROW_SHELL,
  MP_BURST_SECTION_OUTER,
} from "@/lib/mediaplan/burstSectionLayout"

export function BurstSection({ children }: { children: ReactNode }) {
  return <div className={MP_BURST_SECTION_OUTER}>{children}</div>
}

export function BurstRowCard({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <Card className={cn(MP_BURST_CARD, className)}>
      <CardContent className={MP_BURST_CARD_CONTENT}>{children}</CardContent>
    </Card>
  )
}

export function BurstRowInner({ children }: { children: ReactNode }) {
  return <div className={MP_BURST_ROW_SHELL}>{children}</div>
}

export function BurstLabel({ children }: { children: ReactNode }) {
  return (
    <div className={MP_BURST_LABEL_COLUMN}>
      <h4 className={MP_BURST_LABEL_HEADING}>{children}</h4>
    </div>
  )
}

export function BurstFieldGrid({
  children,
  className = MP_BURST_GRID_7,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={className}>{children}</div>
}

/**
 * A burst's start and end as one field (Q933), spanning the Start and End
 * columns. Each date is still its own form value (the `bursts` shape), with
 * its own error message; the end-before-start message sits under both (C-355).
 */
export function BurstDateRangeFormField<T extends FieldValues>({
  control,
  startName,
  endName,
  label,
  burstLabel,
  campaignStartDate,
  campaignEndDate,
  isDateDisabled,
  wrapInput,
}: {
  control: Control<T>
  startName: FieldPath<T>
  endName: FieldPath<T>
  /** Visible label above the field; none when the grid has a header row. */
  label?: string
  /** Names the boxes, e.g. "burst 1, line 2". */
  burstLabel: string
  campaignStartDate?: Date | null
  campaignEndDate?: Date | null
  isDateDisabled?: (date: Date) => boolean
  wrapInput?: DateRangeFieldProps["wrapInput"]
}) {
  const id = useId()
  const s = useController({ control, name: startName })
  const e = useController({ control, name: endName })
  const errorProps = (state: typeof s.fieldState, which: string) =>
    state.error ? { "aria-invalid": true, "aria-describedby": `${id}-${which}` } : {}
  return (
    <div className={MP_BURST_DATE_RANGE}>
      {label ? <span className={cn(MP_BURST_FIELD_LABEL, "font-medium")}>{label}</span> : null}
      <DateRangeField
        start={s.field.value}
        end={e.field.value}
        onStartChange={s.field.onChange}
        onEndChange={e.field.onChange}
        startInputProps={{
          ref: s.field.ref,
          name: s.field.name,
          onBlur: s.field.onBlur,
          "aria-label": `Start date, ${burstLabel}`,
          ...errorProps(s.fieldState, "start"),
        }}
        endInputProps={{
          ref: e.field.ref,
          name: e.field.name,
          onBlur: e.field.onBlur,
          "aria-label": `End date, ${burstLabel}`,
          ...errorProps(e.fieldState, "end"),
        }}
        campaignStartDate={campaignStartDate}
        campaignEndDate={campaignEndDate}
        isDateDisabled={isDateDisabled}
        wrapInput={wrapInput}
      />
      {s.fieldState.error ? (
        <p id={`${id}-start`} className="text-sm font-medium text-destructive">
          {String(s.fieldState.error.message)}
        </p>
      ) : null}
      {e.fieldState.error ? (
        <p id={`${id}-end`} className="text-sm font-medium text-destructive">
          {String(e.fieldState.error.message)}
        </p>
      ) : null}
      <EndDateOrderMessage start={s.field.value} end={e.field.value} />
    </div>
  )
}

export function BurstFieldLabel({ children }: { children: ReactNode }) {
  return <FormLabel className={MP_BURST_FIELD_LABEL}>{children}</FormLabel>
}

export function BurstReadonlyMetric({
  label,
  name,
  value,
  muted = false,
  note,
  warning,
}: {
  label: string
  /** Full accessible name, e.g. "Production Total, burst 1, line 2". */
  name?: string
  value: string
  muted?: boolean
  note?: string
  warning?: ReactNode
}) {
  const id = useId()
  return (
    <div className={MP_BURST_READONLY_CELL}>
      <Label htmlFor={id} className={cn(MP_BURST_FIELD_LABEL, "leading-tight")}>
        {label}
      </Label>
      <div className="flex items-center gap-1">
        <Input
          id={id}
          type="text"
          aria-label={name}
          className={cn(
            MP_BURST_READONLY_INPUT,
            muted && "bg-muted/30 border-border/40 text-muted-foreground",
          )}
          value={value}
          readOnly
        />
        {warning}
      </div>
      {note ? (
        <span className="text-[11px] text-muted-foreground">{note}</span>
      ) : null}
    </div>
  )
}

