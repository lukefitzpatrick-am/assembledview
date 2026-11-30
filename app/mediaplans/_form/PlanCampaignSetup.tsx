"use client"

import type { ReactNode } from "react"
import type { UseFormReturn } from "react-hook-form"

import { CampaignStatusControl } from "@/components/campaign/CampaignStatusControl"
import { CampaignDatePresetBar } from "@/components/mediaplans/CampaignDatePresetBar"
import { Field } from "@/components/ui/field"
import { FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { MoneyInput } from "@/components/ui/MoneyInput"
import { SingleDatePicker } from "@/components/ui/single-date-picker"
import { cn } from "@/lib/utils"

import { PlanStepHeading } from "./planFormChrome"
import type { PlanFormValues } from "./usePlanForm"

/**
 * Step 01, Campaign setup, for both plan pages (S3 A2.1). The page owns the
 * client field (create picks a client, edit shows it locked) and anything it
 * adds after the budget (create's planner targets).
 */

const LABEL = "text-sm font-medium text-text-secondary"
const READ_ONLY_BOX = "flex h-10 w-full items-center rounded-md border border-border/40 bg-muted/30 px-3 py-2 text-sm text-foreground"

const COPY = {
  create: {
    mbaNumber: "This field is automatically generated based on the MBA Identifier.",
    planVersion: "This is the media plan version.",
  },
  edit: {
    mbaNumber: "This field is automatically generated when the campaign is saved.",
    planVersion: "This is the media plan version you are editing.",
  },
} as const

export function PlanCampaignSetup(props: {
  mode: "create" | "edit"
  form: UseFormReturn<PlanFormValues>
  /** The first field in the grid: the client. */
  clientField: ReactNode
  /** Rendered right after the budget field. */
  afterBudget?: ReactNode
  status: { mbaNumber: string | null | undefined; persisted: boolean; startDate: unknown; endDate: unknown }
  /** Shown when the form has no plan number yet. */
  planVersionFallback: string
  /** Extra step after a date preset is applied (edit marks the plan unsaved). */
  onDatesPreset?: () => void
}) {
  const { mode, form } = props
  const copy = COPY[mode]

  const datePicker = (name: "mp_campaigndates_start" | "mp_campaigndates_end", label: string) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field, fieldState }) => (
        <Field label={label} required error={fieldState.error?.message}>
          {(controlProps) => (
            <SingleDatePicker
              {...controlProps}
              ref={field.ref}
              name={field.name}
              onBlur={field.onBlur}
              value={field.value}
              onChange={field.onChange}
              className={cn("w-full pl-3 text-left font-normal", !field.value && "text-muted-foreground")}
              calendarContext="general"
              dateFormat="PPP"
              placeholder={<span>Pick a date</span>}
              iconClassName="ml-auto h-4 w-4 opacity-50"
              isDateDisabled={(date) => date > new Date("2100-01-01")}
            />
          )}
        </Field>
      )}
    />
  )

  const textField = (name: "mp_brand" | "mp_clientcontact" | "mp_ponumber", label: string) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel className={LABEL}>{label}</FormLabel>
          <FormControl>
            <Input {...field} value={String(field.value ?? "")} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )

  return (
    <section
      id="campaign-setup"
      data-create-step={mode === "create" || undefined}
      className="scroll-mt-[18px] rounded-frame border border-border bg-card p-4 shadow-e1 sm:p-5"
    >
      <PlanStepHeading step="campaign-setup" description="Set the core campaign details and planning model before allocating channels." />
      <div className="grid grid-cols-1 gap-6">
        <div
          id="builder-section-campaign"
          className="flex h-full min-w-0 flex-col gap-4 overflow-visible rounded-card border border-border bg-surface-panel shadow-e0 scroll-mt-24"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 bg-muted/20 px-6 pb-3 pt-5">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Campaign Details</h3>
            <CampaignDatePresetBar
              onApply={({ start, end }) => {
                form.setValue("mp_campaigndates_start", start, { shouldDirty: true, shouldValidate: true })
                form.setValue("mp_campaigndates_end", end, { shouldDirty: true, shouldValidate: true })
                props.onDatesPreset?.()
              }}
            />
          </div>
          <div className="grid w-full flex-1 grid-cols-1 gap-4 px-6 pb-6 md:grid-cols-2 xl:grid-cols-4">
            {props.clientField}

            <FormField
              control={form.control}
              name="mp_campaignname"
              render={({ field, fieldState }) => (
                <Field label="Campaign Name" required error={fieldState.error?.message}>
                  <Input {...field} value={String(field.value ?? "")} />
                </Field>
              )}
            />

            {textField("mp_brand", "Brand")}

            <FormField
              control={form.control}
              name="mp_campaignstatus"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className={LABEL}>Campaign Status</FormLabel>
                  <FormControl>
                    <CampaignStatusControl
                      mbaNumber={props.status.mbaNumber}
                      persisted={props.status.persisted}
                      status={String(field.value ?? "")}
                      startDate={props.status.startDate}
                      endDate={props.status.endDate}
                      onStatusCommitted={(next) => {
                        form.setValue("mp_campaignstatus", next, { shouldDirty: false, shouldValidate: true })
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {textField("mp_clientcontact", "Client Contact")}
            {textField("mp_ponumber", "PO Number")}

            <div id="builder-field-campaign-dates" className="sm:col-span-2 scroll-mt-24">
              <div className="grid gap-4 sm:grid-cols-2">
                {datePicker("mp_campaigndates_start", "Campaign Start Date")}
                {datePicker("mp_campaigndates_end", "Campaign End Date")}
              </div>
            </div>

            <FormField
              control={form.control}
              name="mp_campaignbudget"
              render={({ field, fieldState }) => (
                <div id="builder-field-campaign-budget" className="scroll-mt-24">
                  <Field label="Campaign Budget" required error={fieldState.error?.message}>
                    {(controlProps) => (
                      <MoneyInput
                        {...controlProps}
                        ref={field.ref}
                        name={field.name}
                        onBlur={field.onBlur}
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 max-[375px]:min-h-11 md:text-sm"
                        value={field.value}
                        onChange={(v) => field.onChange(v ?? 0)}
                      />
                    )}
                  </Field>
                </div>
              )}
            />

            {props.afterBudget}

            <FormField
              control={form.control}
              name="mbaidentifier"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className={LABEL}>MBA Identifier</FormLabel>
                  <div className={cn(READ_ONLY_BOX, !field.value && "text-muted-foreground")}>
                    <span className="truncate">{field.value || "No client selected"}</span>
                  </div>
                  <FormDescription className="text-[11px]">
                    This field is automatically populated based on the selected client.
                  </FormDescription>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="mba_number"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className={LABEL}>MBA Number</FormLabel>
                  <div className={cn(READ_ONLY_BOX, !field.value && "text-muted-foreground")}>
                    <span className="truncate tabular-nums">{field.value || "No MBA Number generated"}</span>
                  </div>
                  <FormDescription className="text-[11px]">{copy.mbaNumber}</FormDescription>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="mp_plannumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className={LABEL}>Media Plan Version</FormLabel>
                  <div className={READ_ONLY_BOX}>
                    <span className="truncate">{field.value || props.planVersionFallback}</span>
                  </div>
                  <FormDescription className="text-[11px]">{copy.planVersion}</FormDescription>
                </FormItem>
              )}
            />
          </div>
        </div>
      </div>
    </section>
  )
}
