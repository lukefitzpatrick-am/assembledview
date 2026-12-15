"use client"

import * as React from "react"
import { Check, ChevronsUpDown } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

export type MultiSelectOption = {
  value: string
  label: string
  keywords?: string
  disabled?: boolean
}

export interface MultiSelectComboboxProps {
  options: readonly MultiSelectOption[]
  values: readonly string[]
  onValuesChange: (values: string[]) => void
  placeholder?: string
  allSelectedText?: string
  selectAllText?: string
  clearAllText?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
  buttonClassName?: string
  contentClassName?: string
  align?: "start" | "center" | "end"
  /**
   * When true, an empty `values` array means “all options selected” (omit filter).
   * Button shows `allSelectedText`, every row appears checked, and toggling one option
   * narrows to an explicit list. “Select all” resets to `[]`.
   */
  emptyMeansAll?: boolean
  /** Associates the trigger with an external `<Label htmlFor={id}>`. */
  id?: string
  /** Tooltip / native title — useful when disabled with a reason. */
  title?: string
}

export function MultiSelectCombobox({
  options,
  values,
  onValuesChange,
  placeholder = "Select options",
  allSelectedText = "All months",
  selectAllText = "Select all",
  clearAllText = "Unselect all",
  searchPlaceholder = "Search...",
  emptyText = "No results found.",
  disabled,
  className,
  buttonClassName,
  contentClassName,
  align = "start",
  emptyMeansAll = false,
  id,
  title,
}: MultiSelectComboboxProps) {
  const [open, setOpen] = React.useState(false)

  const valuesSet = React.useMemo(() => new Set(values), [values])
  const selectableOptions = React.useMemo(() => options.filter((o) => !o.disabled), [options])
  const allSelectableValues = React.useMemo(() => selectableOptions.map((o) => o.value), [selectableOptions])
  const implicitAll = Boolean(emptyMeansAll && values.length === 0 && allSelectableValues.length > 0)
  const isAllSelected = React.useMemo(() => {
    if (!allSelectableValues.length) return false
    if (implicitAll) return true
    return allSelectableValues.every((value) => valuesSet.has(value))
  }, [allSelectableValues, implicitAll, valuesSet])

  const selectedLabels = React.useMemo(() => {
    const map = new Map(options.map((o) => [o.value, o.label]))
    return values.map((v) => map.get(v)).filter(Boolean) as string[]
  }, [options, values])

  const buttonText = React.useMemo(() => {
    if (!values.length) {
      if (implicitAll) return allSelectedText
      return placeholder
    }
    if (isAllSelected) return allSelectedText
    // One pick shows its name; more show a count, so the button never truncates mid-list.
    if (selectedLabels.length === 1) return selectedLabels[0]
    return `${values.length} selected`
  }, [allSelectedText, implicitAll, isAllSelected, placeholder, selectedLabels, values.length])

  const toggle = React.useCallback(
    (value: string) => {
      if (implicitAll) {
        onValuesChange([value])
        return
      }
      if (valuesSet.has(value)) {
        onValuesChange(values.filter((v) => v !== value))
      } else {
        onValuesChange([...values, value])
      }
    },
    [implicitAll, onValuesChange, values, valuesSet]
  )

  const selectAll = React.useCallback(() => {
    if (emptyMeansAll) {
      onValuesChange([])
    } else {
      onValuesChange(allSelectableValues)
    }
  }, [allSelectableValues, emptyMeansAll, onValuesChange])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between", buttonClassName)}
          disabled={disabled}
          title={title}
        >
          <span
            className={cn(
              "truncate",
              !values.length && !implicitAll ? "text-muted-foreground" : undefined,
              className
            )}
          >
            {buttonText}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      {/* At least 14rem wide, so the Select all / Unselect all row fits under a short button. */}
      <PopoverContent
        className={cn("w-[--radix-popover-trigger-width] min-w-56 p-0", contentClassName)}
        align={align}
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-border px-1 py-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || selectableOptions.length === 0 || (!implicitAll && isAllSelected)}
              onClick={selectAll}
            >
              {selectAllText}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || values.length === 0}
              onClick={() => onValuesChange([])}
            >
              {clearAllText}
            </Button>
          </div>
          <CommandList aria-multiselectable="true">
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const isSelected = implicitAll || valuesSet.has(option.value)
                const searchValue = `${option.label} ${option.keywords ?? ""}`.trim()

                return (
                  <CommandItem
                    key={option.value}
                    value={searchValue}
                    disabled={option.disabled}
                    onSelect={() => toggle(option.value)}
                    aria-checked={isSelected}
                    // Keyboard and hover highlight is the soft muted fill, so it never reads as the pick;
                    // the box shows what is picked (the brand accent fill looked like a selection).
                    className="data-[selected=true]:bg-muted data-[selected=true]:text-foreground"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-primary",
                        isSelected ? "bg-primary text-primary-foreground" : "bg-background",
                      )}
                    >
                      {isSelected ? <Check className="!h-3 !w-3" /> : null}
                    </span>
                    <span className="truncate">{option.label}</span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

