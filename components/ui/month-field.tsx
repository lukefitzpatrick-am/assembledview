"use client"

import * as React from "react"
import { format } from "date-fns"
import { CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"
import { announce } from "@/components/ui/announcer"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { parseTypedMonth } from "@/lib/dates/typedDate"

export interface MonthFieldProps
  extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "type" | "min" | "max"> {
  /** yyyy-MM, or "" for no month: the same value a browser month box gives. */
  value: string
  onValueChange: (yyyyMm: string) => void
  /** yyyy-MM bounds, as on a browser month box. */
  min?: string
  max?: string
}

const BAD_MONTH = "We could not read that month. Try 02/2027 or Feb 2027."
const RESYNC = "\u0000"
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

const toKey = (d: Date) => format(d, "yyyy-MM")
const fromKey = (key: string | undefined) => {
  const m = key?.match(/^(\d{4})-(\d{2})$/)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : undefined
}
const show = (key: string) => {
  const d = fromKey(key)
  return d ? format(d, "MMM yyyy") : ""
}

/**
 * A month field in place of a browser `type="month"` box (DP4, Q935), which
 * desktop Firefox and Safari show as plain text. Type a month (02/2027,
 * Feb 2027) or pick it from a year of month buttons. The value is yyyy-MM and
 * changes only on Enter, on leaving the field or on a pick.
 */
export const MonthField = React.forwardRef<HTMLInputElement, MonthFieldProps>(function MonthField(
  { value, onValueChange, min, max, className, disabled, onBlur, onKeyDown, placeholder = "mm/yyyy", ...inputProps },
  ref
) {
  const saved = fromKey(value) ? value : ""
  const [open, setOpen] = React.useState(false)
  const [text, setText] = React.useState(show(saved))
  const [bad, setBad] = React.useState(false)
  const [shown, setShown] = React.useState(saved)
  if (saved !== shown) {
    setShown(saved)
    setText(show(saved))
    setBad(false)
  }
  const [intoPicker, setIntoPicker] = React.useState(false)
  // Unreadable text fails the form's own required/validity check, so it cannot be sent as blank.
  React.useEffect(() => {
    inputRef.current?.setCustomValidity(bad ? BAD_MONTH : "")
  }, [bad])
  const [year, setYear] = React.useState(() => (fromKey(saved) ?? new Date()).getFullYear())
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const popoverId = React.useId()

  const allowed = (key: string) => (!min || key >= min) && (!max || key <= max)
  const typed = text.trim() ? parseTypedMonth(text) : null
  const typedKey = typed ? toKey(typed) : null
  // As on a browser month box, min and max grey out the picker; a typed month is the page's to check.
  const typedOk = typedKey != null

  function commit(key: string) {
    setText(show(key))
    setBad(false)
    if (key === saved) return
    onValueChange(key)
    // Show the value again on the next render, so a change the page refused does not stay on screen.
    setShown(RESYNC)
  }

  /** Read the text as typed. Returns false when it cannot be read. */
  function commitText(): boolean {
    if (!text.trim()) commit("")
    else if (typedOk) commit(typedKey!)
    else {
      setBad(true)
      announce(BAD_MONTH)
      return false
    }
    return true
  }

  function openPicker(focusMonth = false) {
    setIntoPicker(focusMonth)
    setYear((typed ?? fromKey(saved) ?? new Date()).getFullYear())
    setOpen(true)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next && !wrapRef.current?.contains(document.activeElement)) commitText()
        setOpen(next)
      }}
    >
      <PopoverAnchor asChild>
        <div
          ref={wrapRef}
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
              const d = parseTypedMonth(e.target.value)
              if (d) setYear(d.getFullYear())
            }}
            onClick={() => {
              if (!open) openPicker()
            }}
            onKeyDown={(e) => {
              onKeyDown?.(e)
              if (e.defaultPrevented) return
              if (e.key === "ArrowDown") {
                e.preventDefault()
                openPicker(true)
              } else if (e.key === "Enter") {
                e.preventDefault()
                if (commitText()) setOpen(false)
              } else if (e.key === "Escape" && open) {
                e.preventDefault()
                setOpen(false)
              } else if (e.key === "Tab") {
                setOpen(false)
              }
            }}
            onBlur={(e) => {
              if (!contentRef.current?.contains(e.relatedTarget as Node)) commitText()
              onBlur?.(e)
            }}
          />
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label="Open month picker"
            className="interactive-tint grid h-8 w-8 shrink-0 place-items-center rounded-md text-primary disabled:cursor-not-allowed"
            onClick={() => (open ? setOpen(false) : openPicker(true))}
          >
            <CalendarIcon className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </PopoverAnchor>
      <PopoverContent
        ref={contentRef}
        id={popoverId}
        className="w-64 p-3"
        align="start"
        aria-label="Choose month"
        onOpenAutoFocus={(e) => {
          // A click or typing keeps focus in the box; ArrowDown or the button goes to the months.
          e.preventDefault()
          if (intoPicker) {
            const el = e.currentTarget as HTMLElement
            el.querySelector<HTMLElement>("button[aria-pressed='true']:not(:disabled), button[aria-pressed]:not(:disabled)")?.focus()
          }
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (contentRef.current?.contains(document.activeElement) || wrapRef.current?.contains(document.activeElement)) {
            inputRef.current?.focus()
          }
        }}
        onInteractOutside={(e) => {
          if (wrapRef.current?.contains(e.target as Node)) e.preventDefault()
        }}
      >
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous year"
            className="interactive-tint grid h-8 w-8 place-items-center rounded-md"
            onClick={() => setYear((y) => y - 1)}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
          <span className="num text-sm font-semibold" aria-live="polite">
            {year}
          </span>
          <button
            type="button"
            aria-label="Next year"
            className="interactive-tint grid h-8 w-8 place-items-center rounded-md"
            onClick={() => setYear((y) => y + 1)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {MONTHS.map((label, i) => {
            const key = `${year}-${String(i + 1).padStart(2, "0")}`
            const selected = key === (typedOk ? typedKey : saved)
            return (
              <button
                key={key}
                type="button"
                disabled={!allowed(key)}
                aria-pressed={selected}
                aria-label={`${label} ${year}`}
                className={cn(
                  "interactive-tint rounded-md py-2 text-sm disabled:cursor-not-allowed disabled:opacity-40",
                  selected && "bg-primary text-primary-foreground"
                )}
                onClick={() => {
                  commit(key)
                  setOpen(false)
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div className="mt-2 flex justify-end border-t border-border pt-2 text-xs">
          <button
            type="button"
            className="interactive-tint rounded-md px-2 py-1 font-semibold text-primary"
            onClick={() => {
              commit("")
              setOpen(false)
            }}
          >
            Clear
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
})
