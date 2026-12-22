"use client"

import * as React from "react"

import { SingleDatePicker, type SingleDatePickerProps } from "@/components/ui/single-date-picker"
import { isoToLocalDate, localDateToIso } from "@/lib/dates/typedDate"

export interface DateInputProps
  extends Omit<SingleDatePickerProps, "value" | "onChange" | "min" | "max"> {
  /** yyyy-MM-dd, or "" for no date: the same value a browser date box gives. */
  value: string
  onValueChange: (iso: string) => void
  /** yyyy-MM-dd bounds, as on a browser date box: they grey out calendar days; a typed date is the page's to check. */
  min?: string
  max?: string
}

/**
 * `SingleDatePicker` for a page that keeps its date as a yyyy-MM-dd string,
 * in place of a browser `type="date"` box (DP3, Q935).
 */
export const DateInput = React.forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  { value, onValueChange, min, max, ...props },
  ref
) {
  const lo = isoToLocalDate(min)
  const hi = isoToLocalDate(max)
  return (
    <SingleDatePicker
      {...props}
      ref={ref}
      value={isoToLocalDate(value)}
      onChange={(d) => onValueChange(localDateToIso(d))}
      calendarDisabled={lo || hi ? (d) => (lo != null && d < lo) || (hi != null && d > hi) : undefined}
    />
  )
})
