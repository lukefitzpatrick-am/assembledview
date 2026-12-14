"use client"

import { useEffect, useState } from "react"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { PrebillScope } from "@/lib/billing/prebillScope"

export type PrebillScopeDialogProps = {
  open: boolean
  /** Default highlighted choice (last session pick). */
  defaultScope?: PrebillScope
  /** Months the line can bill into ("June 2026"), earliest first. */
  monthOptions?: string[]
  /** Preselected month: the campaign's first month. */
  defaultMonth?: string
  /** First campaign month; earlier options are labelled "before the start". */
  campaignFirstMonth?: string
  /** False when the line has no fee: one Prebill button, no scope choice. */
  showScope?: boolean
  onChoose: (scope: PrebillScope, monthYear: string | undefined) => void
  onCancel: () => void
}

/**
 * MB-8 + Q340-352 — compact Prebill choice: the month to bill into (any campaign
 * month, or up to three months before the start), then Media only (default) or
 * Media + fee. The line's ad serving always moves with its media.
 */
export function PrebillScopeDialog({
  open,
  defaultScope = "media_only",
  monthOptions = [],
  defaultMonth,
  campaignFirstMonth,
  showScope = true,
  onChoose,
  onCancel,
}: PrebillScopeDialogProps) {
  const [month, setMonth] = useState<string | undefined>(defaultMonth)
  useEffect(() => {
    if (open) setMonth(defaultMonth)
  }, [open, defaultMonth])

  const firstIdx = campaignFirstMonth ? monthOptions.indexOf(campaignFirstMonth) : -1

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel()
      }}
    >
      <AlertDialogContent className="max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>⚡ Prebill</AlertDialogTitle>
          <AlertDialogDescription>
            Bill this line in one month. Its ad serving moves with the media.
            {showScope
              ? " Media only keeps fee on delivery timing (default). Media + fee also prepays the agency fee."
              : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {monthOptions.length > 0 ? (
          <div className="space-y-1.5">
            <Label htmlFor="prebill-month">Bill in</Label>
            <Select value={month} onValueChange={setMonth}>
              <SelectTrigger id="prebill-month">
                <SelectValue placeholder="Choose a month" />
              </SelectTrigger>
              <SelectContent>
                {monthOptions.map((m, i) => (
                  <SelectItem key={m} value={m}>
                    {firstIdx > 0 && i < firstIdx ? `${m} (before the start)` : m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <AlertDialogFooter className="flex-col gap-2 sm:flex-col">
          {showScope ? (
            <>
              <Button
                type="button"
                variant={defaultScope === "media_only" ? "action" : "outline"}
                className="w-full"
                onClick={() => onChoose("media_only", month)}
              >
                Media only
              </Button>
              <Button
                type="button"
                variant={defaultScope === "media_and_fee" ? "action" : "outline"}
                className="w-full"
                onClick={() => onChoose("media_and_fee", month)}
              >
                Media + fee
              </Button>
            </>
          ) : (
            <Button type="button" variant="action" className="w-full" onClick={() => onChoose("media_only", month)}>
              Prebill
            </Button>
          )}
          <AlertDialogCancel type="button" className="w-full sm:w-full">
            Cancel
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
