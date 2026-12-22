"use client"

import * as React from "react"
import { differenceInCalendarDays } from "date-fns"
import { CalendarIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { announce } from "@/components/ui/announcer"
import { burstShortcutItems, ShortcutLinks, type DateShortcut } from "@/components/ui/burst-shortcuts"
import { Calendar } from "@/components/ui/calendar"
import { MonthStrip } from "@/components/ui/month-strip"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { isValidPickerDate, resolveDatePickerMonth } from "@/lib/date-picker-anchor"
import { formatDateWords, formatFieldDate, parseTypedDate } from "@/lib/dates/typedDate"

type Part = "start" | "end"
type PartInputProps = Omit<React.ComponentProps<"input">, "value" | "onChange" | "type">

export interface DateRangeFieldProps {
  start?: Date | null
  end?: Date | null
  /** Called only when that end of the range really changes. */
  onStartChange: (date: Date | undefined) => void
  onEndChange: (date: Date | undefined) => void
  /** ref, name, onBlur, aria-label and error wiring for each typed box. */
  startInputProps?: PartInputProps & { ref?: React.Ref<HTMLInputElement> }
  endInputProps?: PartInputProps & { ref?: React.Ref<HTMLInputElement> }
  campaignStartDate?: Date | null
  campaignEndDate?: Date | null
  isDateDisabled?: (date: Date) => boolean
  /** Wraps one typed box, e.g. the plan draft's changed-field ring. */
  wrapInput?: (part: Part, input: React.ReactNode) => React.ReactNode
  disabled?: boolean
  className?: string
  /** Footer shortcuts, worked out each time the popup renders so they never go stale; the burst ones (Q934) when not given. */
  presets?: () => readonly DateShortcut[]
  /** Runs after a shortcut sets both ends (the plan page marks unsaved changes). */
  onPreset?: () => void
  /** The field's name for screen readers. */
  groupLabel?: string
  /** Shows the length in weeks beside the dates (Campaign dates, Q951). */
  showWeeks?: boolean
}

const BAD_DATE = "We could not read that date. Try 03/02/2027 or 3 Feb."
const NOT_ALLOWED = "That date is not allowed here."
const RESYNC = "\u0000"

const sameDay = (a?: Date | null, b?: Date | null) =>
  isValidPickerDate(a) && isValidPickerDate(b)
    ? formatFieldDate(a) === formatFieldDate(b)
    : !isValidPickerDate(a) && !isValidPickerDate(b)

/** One typed box's text, kept in step with its saved value (as `SingleDatePicker`). */
function useTypedPart(value: Date | undefined, isDateDisabled?: (date: Date) => boolean) {
  const valueText = value ? formatFieldDate(value) : ""
  const [text, setText] = React.useState(valueText)
  const [bad, setBad] = React.useState(false)
  const [shown, setShown] = React.useState(valueText)
  if (valueText !== shown) {
    setShown(valueText)
    setText(valueText)
    setBad(false)
  }
  const typed = text.trim() ? parseTypedDate(text) : null
  const ok = typed != null && !isDateDisabled?.(typed)
  return { text, setText, bad, setBad, typed, ok, resync: () => setShown(RESYNC) }
}

/**
 * A burst's start and end in one field (date picker option 2, Q933-Q934):
 * type either date, or pick start then end on a two month calendar with the
 * month strip and one-click shortcuts. Each end saves on Enter, on leaving
 * its box or on a pick, never per keystroke; unreadable text stays on screen,
 * marked, and the last good date is kept.
 */
export function DateRangeField({
  start,
  end,
  onStartChange,
  onEndChange,
  startInputProps,
  endInputProps,
  campaignStartDate,
  campaignEndDate,
  isDateDisabled,
  wrapInput = (_part, input) => input,
  disabled,
  className,
  presets,
  onPreset,
  groupLabel = "Burst dates",
  showWeeks = false,
}: DateRangeFieldProps) {
  const from = isValidPickerDate(start) ? start : undefined
  const to = isValidPickerDate(end) ? end : undefined
  const parts = { start: useTypedPart(from, isDateDisabled), end: useTypedPart(to, isDateDisabled) }
  const [open, setOpen] = React.useState(false)
  const [picking, setPicking] = React.useState<Part>("start")
  const [intoCalendar, setIntoCalendar] = React.useState(false)
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const inputRefs = { start: React.useRef<HTMLInputElement | null>(null), end: React.useRef<HTMLInputElement | null>(null) }
  const contentRef = React.useRef<HTMLDivElement>(null)
  const closedByEscape = React.useRef(false)
  const lastFocused = React.useRef<Part>("start")
  const popoverId = React.useId()

  const campaign =
    isValidPickerDate(campaignStartDate) && isValidPickerDate(campaignEndDate)
      ? { from: campaignStartDate, to: campaignEndDate }
      : undefined
  const monthContext = { kind: "media-burst" as const, role: "start" as const, campaignStart: campaignStartDate, campaignEnd: campaignEndDate }
  const [month, setMonth] = React.useState(() => resolveDatePickerMonth(from ?? to, monthContext))

  const shownStart = parts.start.ok ? parts.start.typed! : from
  const shownEnd = parts.end.ok ? parts.end.typed! : to

  function openPicker(part: Part, focusDay: boolean, showDate?: Date) {
    setPicking(part)
    setIntoCalendar(focusDay)
    if (!open) {
      setMonth(resolveDatePickerMonth(showDate ?? (part === "end" ? shownEnd ?? shownStart : shownStart ?? shownEnd), monthContext))
      setOpen(true)
    } else if (focusDay) {
      contentRef.current?.querySelector<HTMLElement>("button[name='day'][tabindex='0']")?.focus()
    }
  }

  function commit(part: Part, d: Date | undefined) {
    const p = parts[part]
    p.setText(d ? formatFieldDate(d) : "")
    p.setBad(false)
    if (sameDay(d, part === "start" ? from : to)) return
    ;(part === "start" ? onStartChange : onEndChange)(d)
    // Show the value again on the next render, so a change the page refused does not stay on screen.
    p.resync()
  }

  /** Read one box as typed. Returns false when it cannot be read. */
  function commitText(part: Part): boolean {
    const p = parts[part]
    if (!p.text.trim()) {
      commit(part, undefined)
      return true
    }
    if (p.ok) {
      commit(part, p.typed!)
      return true
    }
    p.setBad(true)
    announce(p.typed ? NOT_ALLOWED : BAD_DATE)
    return false
  }

  function commitRange(a: Date | undefined, b: Date | undefined) {
    commit("start", a)
    commit("end", b)
    setOpen(false)
  }

  function pickDay(d: Date) {
    if (picking === "start") {
      // The saved end stays until the end is picked; a start after it shows the end-before-start message.
      commit("start", d)
      setPicking("end")
      return
    }
    if (shownStart && d < shownStart) {
      commit("start", d)
      setPicking("end")
      return
    }
    commit("end", d)
    setOpen(false)
  }

  const badPart = parts.start.bad ? parts.start : parts.end.bad ? parts.end : null
  const status = badPart
    ? badPart.typed
      ? NOT_ALLOWED
      : BAD_DATE
    : shownStart && shownEnd && shownEnd >= shownStart
      ? `${formatDateWords(shownStart)} to ${formatDateWords(shownEnd)}, ${differenceInCalendarDays(shownEnd, shownStart) + 1} days`
      : picking === "end"
        ? "Now pick the end date"
        : "Type both dates, or pick start then end"

  function box(part: Part) {
    const p = parts[part]
    const { ref, onBlur, onKeyDown, ...rest } = (part === "start" ? startInputProps : endInputProps) ?? {}
    return wrapInput(
      part,
      <input
        {...rest}
        ref={(el) => {
          inputRefs[part].current = el
          if (typeof ref === "function") ref(el)
          else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = el
        }}
        type="text"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={part === "start" ? "Start" : "End"}
        value={p.text}
        aria-invalid={p.bad || rest["aria-invalid"] || undefined}
        role="combobox"
        aria-haspopup="dialog"
        aria-controls={open ? popoverId : undefined}
        aria-expanded={open}
        className="num w-[5.75rem] min-w-0 rounded-input bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        onFocus={() => {
          lastFocused.current = part
          // A day clicked next sets the box that has focus.
          if (open) setPicking(part)
        }}
        onChange={(e) => {
          p.setText(e.target.value)
          p.setBad(false)
          const d = parseTypedDate(e.target.value)
          if (!open) openPicker(part, false, d ?? undefined)
          else {
            setPicking(part)
            if (d) setMonth(d)
          }
        }}
        onClick={() => {
          if (!open) openPicker(part, false)
          else setPicking(part)
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e)
          if (e.defaultPrevented) return
          if (e.key === "ArrowDown") {
            e.preventDefault()
            openPicker(part, true)
          } else if (e.key === "Enter") {
            e.preventDefault()
            if (!commitText(part)) return
            if (part === "start") inputRefs.end.current?.focus()
            else setOpen(false)
          } else if (e.key === "Escape" && open) {
            e.preventDefault()
            setOpen(false)
          } else if (e.key === "Tab" && (part === "end" ? !e.shiftKey : e.shiftKey)) {
            setOpen(false)
          }
        }}
        onBlur={(e) => {
          // Leaving for the calendar is not leaving the field.
          if (!contentRef.current?.contains(e.relatedTarget as Node)) commitText(part)
          onBlur?.(e)
        }}
      />
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // Closed by a click elsewhere while focus was in the calendar: still save what was typed.
        if (!next && !wrapRef.current?.contains(document.activeElement)) {
          commitText("start")
          commitText("end")
        }
        setOpen(next)
      }}
    >
      <PopoverAnchor asChild>
        <div
          ref={wrapRef}
          role="group"
          aria-label={groupLabel}
          className={cn(
            "flex h-10 w-full items-center gap-1 rounded-input border border-input bg-background pl-3 pr-1 text-sm ring-offset-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2",
            (parts.start.bad || parts.end.bad) && "border-destructive",
            disabled && "cursor-not-allowed opacity-50",
            className
          )}
        >
          {box("start")}
          <span aria-hidden className="px-1 text-muted-foreground">
            to
          </span>
          {box("end")}
          {showWeeks && from && to && to >= from ? (
            <span className="num ml-2 whitespace-nowrap text-xs text-muted-foreground">
              {lengthWords(differenceInCalendarDays(to, from) + 1)}
            </span>
          ) : null}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label="Open calendar"
            className="interactive-tint ml-auto grid h-full max-h-8 w-8 shrink-0 place-items-center rounded-md text-primary disabled:cursor-not-allowed"
            onClick={() => (open ? setOpen(false) : openPicker(lastFocused.current, true))}
          >
            <CalendarIcon className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </PopoverAnchor>
      <PopoverContent
        ref={contentRef}
        id={popoverId}
        className="w-auto p-0"
        align="start"
        aria-label={`Choose ${groupLabel.toLowerCase()}`}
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
            closedByEscape.current || wrapRef.current?.contains(active) || contentRef.current?.contains(active)
          closedByEscape.current = false
          if (back) inputRefs[lastFocused.current].current?.focus()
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
          mode="range"
          numberOfMonths={2}
          month={month}
          onMonthChange={setMonth}
          selected={{ from: shownStart, to: picking === "end" && !shownEnd ? undefined : shownEnd }}
          onDayClick={(d, modifiers) => {
            if (!modifiers.disabled) pickDay(d)
          }}
          disabled={isDateDisabled}
          modifiers={campaign ? { campaign } : undefined}
          modifiersClassNames={campaign ? { campaign: "bg-accent/20" } : undefined}
          initialFocus={intoCalendar}
          classNames={{ nav: "hidden" }}
        />
        <div className="flex w-0 min-w-full items-center justify-between gap-2 border-t border-border px-2 pt-1.5 text-xs">
          <ShortcutLinks
            items={presets?.() ?? burstShortcutItems(campaign)}
            onPick={(a, b) => {
              commitRange(a, b)
              onPreset?.()
            }}
          />
          <span className="flex shrink-0 gap-1">
            <button
              type="button"
              className="interactive-tint rounded-md px-2 py-1 font-semibold text-primary"
              onClick={() => commitRange(undefined, undefined)}
            >
              Clear
            </button>
            <button
              type="button"
              className="interactive-tint rounded-md px-2 py-1 font-semibold text-primary"
              onClick={() => setOpen(false)}
            >
              Done
            </button>
          </span>
        </div>
        <p className={cn("w-0 min-w-full px-3 pb-2 pt-0.5 text-xs", badPart ? "font-medium text-destructive" : "text-muted-foreground")}>
          {status}
        </p>
      </PopoverContent>
    </Popover>
  )
}

/** "6 weeks", "1.5 weeks" (to the nearest half week), or days when under a week. */
function lengthWords(days: number) {
  const n = days < 7 ? days : Math.round(days / 3.5) / 2
  const unit = days < 7 ? "day" : "week"
  return `${n} ${unit}${n === 1 ? "" : "s"}`
}
