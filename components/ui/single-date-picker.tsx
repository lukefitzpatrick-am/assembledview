"use client"

import * as React from "react"
import { CalendarIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { announce } from "@/components/ui/announcer"
import { burstShortcutItems, ShortcutLinks } from "@/components/ui/burst-shortcuts"
import { Calendar } from "@/components/ui/calendar"
import { MonthStrip } from "@/components/ui/month-strip"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import {
  isValidPickerDate,
  resolveDatePickerMonth,
  type DatePickerMonthContext,
} from "@/lib/date-picker-anchor"
import { formatDateWords, formatFieldDate, parseTypedDate } from "@/lib/dates/typedDate"

export interface SingleDatePickerProps
  extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "placeholder" | "type"> {
  value?: Date | null
  /** `how` says what saved it: a pick or Today/Clear, Enter, or leaving the field. */
  onChange: (date: Date | undefined, how: "pick" | "enter" | "blur") => void
  calendarContext?: "general" | "media-burst"
  mediaBurstRole?: "start" | "end"
  campaignStartDate?: Date | null
  campaignEndDate?: Date | null
  isDateDisabled?: (date: Date) => boolean
  /** Greys out calendar days only; typed dates are the page's to check (a browser date box's min/max). */
  calendarDisabled?: (date: Date) => boolean
  placeholder?: string
  align?: "start" | "end" | "center"
  /**
   * A burst edge kept in its own cell (Schedule grid): the calendar shows two
   * months with the burst's start to end shaded, and the burst shortcuts,
   * which set both ends through `onRange` (Q933, Q934).
   */
  burstRange?: { start?: Date | null; end?: Date | null; onRange: (start: Date, end: Date) => void }
}

const BAD_DATE = "We could not read that date. Try 03/02/2027 or 3 Feb."
const NOT_ALLOWED = "That date is not allowed here."
const RESYNC = "\u0000"

const sameDay = (a?: Date | null, b?: Date | null) =>
  isValidPickerDate(a) && isValidPickerDate(b)
    ? formatFieldDate(a) === formatFieldDate(b)
    : !isValidPickerDate(a) && !isValidPickerDate(b)

/**
 * The one date field (date picker option 2, Q930-Q932): type a date (or a word
 * like "today", "+2w") or pick it from a calendar with a month strip on top.
 * Shows dd/mm/yyyy. The form value changes only when a whole date is read, on
 * Enter, on leaving the field or on a pick; text it cannot read stays on
 * screen, marked, and the last good date is kept.
 */
export const SingleDatePicker = React.forwardRef<HTMLInputElement, SingleDatePickerProps>(
  function SingleDatePicker(
    {
      value,
      onChange,
      calendarContext = "general",
      mediaBurstRole = "start",
      campaignStartDate,
      campaignEndDate,
      isDateDisabled,
      calendarDisabled,
      placeholder = "dd/mm/yyyy",
      align = "start",
      burstRange,
      className,
      disabled,
      onBlur,
      onKeyDown,
      title,
      ...inputProps
    },
    ref
  ) {
    const selected = isValidPickerDate(value) ? value : undefined
    const [open, setOpen] = React.useState(false)
    const [text, setText] = React.useState(selected ? formatFieldDate(selected) : "")
    const [bad, setBad] = React.useState(false)
    const [intoCalendar, setIntoCalendar] = React.useState(false)
    const wrapRef = React.useRef<HTMLDivElement>(null)
    const inputRef = React.useRef<HTMLInputElement | null>(null)
    const contentRef = React.useRef<HTMLDivElement>(null)
    const closedByEscape = React.useRef(false)
    const popoverId = React.useId()
    // Unreadable text fails the form's own required/validity check, so it cannot be sent as blank.
    React.useEffect(() => {
      inputRef.current?.setCustomValidity(bad ? BAD_DATE : "")
    }, [bad])

    const monthContext = React.useMemo<DatePickerMonthContext>(
      () =>
        calendarContext === "general"
          ? { kind: "general" }
          : { kind: "media-burst", role: mediaBurstRole, campaignStart: campaignStartDate, campaignEnd: campaignEndDate },
      [calendarContext, mediaBurstRole, campaignStartDate, campaignEndDate]
    )
    const [month, setMonth] = React.useState(() => resolveDatePickerMonth(selected, monthContext))

    // An outside change to the value (another field, a reset) rewrites the text.
    const valueText = selected ? formatFieldDate(selected) : ""
    const [shownValue, setShownValue] = React.useState(valueText)
    if (valueText !== shownValue) {
      setShownValue(valueText)
      setText(valueText)
      setBad(false)
    }

    const typed = text.trim() ? parseTypedDate(text) : null
    const typedOk = typed != null && !isDateDisabled?.(typed)
    const campaign =
      isValidPickerDate(campaignStartDate) && isValidPickerDate(campaignEndDate)
        ? { from: campaignStartDate, to: campaignEndDate }
        : undefined
    const burst =
      burstRange && isValidPickerDate(burstRange.start) && isValidPickerDate(burstRange.end) && burstRange.start <= burstRange.end
        ? { from: burstRange.start, to: burstRange.end }
        : undefined
    const modifiers = { ...(campaign ? { campaign } : {}), ...(burst ? { burst } : {}) }

    function openPicker(focusDay: boolean, showDate = typedOk ? typed : selected) {
      setIntoCalendar(focusDay)
      if (!open) {
        setMonth(resolveDatePickerMonth(showDate, monthContext))
        setOpen(true)
      } else if (focusDay) {
        contentRef.current?.querySelector<HTMLElement>("button[name='day'][tabindex='0']")?.focus()
      }
    }

    function commit(d: Date | undefined, how: "pick" | "enter" | "blur") {
      setText(d ? formatFieldDate(d) : "")
      setBad(false)
      if (sameDay(d, selected)) return
      onChange(d, how)
      // Show the value again on the next render, so a change the page refused does not stay on screen.
      setShownValue(RESYNC)
    }

    /** Read the text as typed. Returns false when it cannot be read. */
    function commitText(how: "enter" | "blur"): boolean {
      if (!text.trim()) {
        commit(undefined, how)
        return true
      }
      if (typedOk) {
        commit(typed!, how)
        return true
      }
      setBad(true)
      announce(typed ? NOT_ALLOWED : BAD_DATE)
      return false
    }

    const status = bad
      ? typed
        ? NOT_ALLOWED
        : BAD_DATE
      : typedOk
        ? formatDateWords(typed!)
        : text.trim()
          ? "Keep typing, for example 03/02/2027"
          : "Type a date or pick one"

    return (
      <Popover
        open={open}
        onOpenChange={(next) => {
          // Closed by a click elsewhere while focus was in the calendar: still save what was typed.
          if (!next && !wrapRef.current?.contains(document.activeElement)) commitText("blur")
          setOpen(next)
        }}
      >
        <PopoverAnchor asChild>
          <div
            ref={wrapRef}
            title={title}
            className={cn(
              "flex h-10 w-full items-center gap-1 rounded-input border border-input bg-background pl-3 pr-1 text-sm ring-offset-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
              bad && "border-destructive",
              disabled && "cursor-not-allowed opacity-50",
              className
            )}
          >
            <input
              {...inputProps}
              ref={(el) => {
                inputRef.current = el
                if (typeof ref === "function") ref(el)
                else if (ref) ref.current = el
              }}
              type="text"
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
              placeholder={placeholder}
              value={text}
              aria-invalid={bad || inputProps["aria-invalid"] || undefined}
              role="combobox"
              aria-haspopup="dialog"
              aria-controls={open ? popoverId : undefined}
              aria-expanded={open}
              className="num min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
              onChange={(e) => {
                setText(e.target.value)
                setBad(false)
                const d = parseTypedDate(e.target.value)
                if (!open) openPicker(false, d ?? selected)
                else if (d) setMonth(d)
              }}
              onClick={() => {
                if (!open) openPicker(false)
              }}
              onKeyDown={(e) => {
                onKeyDown?.(e)
                if (e.defaultPrevented) return
                if (e.key === "ArrowDown") {
                  e.preventDefault()
                  openPicker(true)
                } else if (e.key === "Enter") {
                  e.preventDefault()
                  if (commitText("enter")) setOpen(false)
                } else if (e.key === "Escape" && open) {
                  e.preventDefault()
                  setOpen(false)
                } else if (e.key === "Tab") {
                  setOpen(false)
                }
              }}
              onBlur={(e) => {
                // Leaving for the calendar is not leaving the field.
                if (!contentRef.current?.contains(e.relatedTarget as Node)) commitText("blur")
                onBlur?.(e)
              }}
            />
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-label="Open calendar"
              className="interactive-tint grid h-full max-h-8 w-8 shrink-0 place-items-center rounded-md text-primary disabled:cursor-not-allowed"
              onClick={() => (open ? setOpen(false) : openPicker(true))}
            >
              <CalendarIcon className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </PopoverAnchor>
        <PopoverContent
          ref={contentRef}
          id={popoverId}
          className="w-auto p-0"
          align={align}
          aria-label="Choose date"
          onOpenAutoFocus={(e) => {
            if (!intoCalendar) e.preventDefault()
          }}
          onEscapeKeyDown={() => {
            closedByEscape.current = true
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            // Back to the field after a pick or Escape, not when the person clicked somewhere else.
            const active = document.activeElement
            const back =
              closedByEscape.current ||
              wrapRef.current?.contains(active) ||
              contentRef.current?.contains(active)
            closedByEscape.current = false
            if (back) inputRef.current?.focus()
          }}
          onInteractOutside={(e) => {
            if (wrapRef.current?.contains(e.target as Node)) e.preventDefault()
          }}
        >
          <MonthStrip
            month={month}
            onMonthChange={setMonth}
            campaignStart={campaign?.from}
            campaignEnd={campaign?.to}
          />
          <Calendar
            mode="single"
            month={month}
            onMonthChange={setMonth}
            selected={typedOk ? typed! : selected}
            onSelect={(d) => {
              if (!d) return
              commit(d, "pick")
              setOpen(false)
            }}
            disabled={
              calendarDisabled ? (d: Date) => calendarDisabled(d) || !!isDateDisabled?.(d) : isDateDisabled
            }
            numberOfMonths={burstRange ? 2 : 1}
            modifiers={modifiers}
            modifiersClassNames={{ campaign: "bg-accent/20", burst: "bg-primary/15" }}
            initialFocus={intoCalendar}
            classNames={{ nav: "hidden" }}
          />
          <div className="flex w-0 min-w-full items-center justify-between gap-2 border-t border-border px-2 py-1.5 text-xs">
            {burstRange ? (
              <ShortcutLinks
                items={burstShortcutItems(campaign)}
                onPick={(a, b) => {
                  burstRange.onRange(a, b)
                  setShownValue(RESYNC)
                  setOpen(false)
                }}
              />
            ) : (
              <span className={cn("px-1", bad ? "font-medium text-destructive" : "text-muted-foreground")}>
                {status}
              </span>
            )}
            <span className="flex shrink-0 gap-1">
              <button
                type="button"
                className="interactive-tint rounded-md px-2 py-1 font-semibold text-primary"
                onClick={() => {
                  commit(new Date(new Date().setHours(0, 0, 0, 0)), "pick")
                  setOpen(false)
                }}
              >
                Today
              </button>
              <button
                type="button"
                className="interactive-tint rounded-md px-2 py-1 font-semibold text-primary"
                onClick={() => {
                  commit(undefined, "pick")
                  setOpen(false)
                }}
              >
                Clear
              </button>
            </span>
          </div>
          {burstRange ? (
            <p className={cn("px-3 pb-2 text-xs", bad ? "font-medium text-destructive" : "text-muted-foreground")}>
              {status}
            </p>
          ) : null}
        </PopoverContent>
      </Popover>
    )
  }
)

SingleDatePicker.displayName = "SingleDatePicker"
