import { zodResolver } from "@hookform/resolvers/zod"
import { useCallback } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { defaultCampaignDateRange } from "@/lib/mediaplan/campaignDatePresets"
import { END_BEFORE_START_MESSAGE, endIsBeforeStart } from "@/lib/mediaplan/dateOrder"
import { extraFeesSchema } from "@/lib/mediaplan/extraFees"
import { PLAN_CHANNEL_FORM_FLAG } from "./planChannels"

/**
 * The plan form both pages build (S3 phase 2, A1): one schema, one set of
 * header names (create's: `mp_client_name`, `mba_number`), and the header
 * check on Save (C-354).
 */

type ChannelFlag = (typeof PLAN_CHANNEL_FORM_FLAG)[keyof typeof PLAN_CHANNEL_FORM_FLAG]

const channelFlagSchema = Object.fromEntries(
  Object.values(PLAN_CHANNEL_FORM_FLAG).map((flag) => [flag, z.boolean()])
) as Record<ChannelFlag, z.ZodBoolean>

const planFormSchema = z
  .object({
    mp_client_name: z.string().min(1, "Client name is required"),
    // Status is a master fact (CampaignStatusControl); a save does not need one, so no message.
    mp_campaignstatus: z.string(),
    mp_campaignname: z.string().min(1, "Campaign name is required"),
    mp_campaigndates_start: z.date({ error: "Start date is required" }),
    mp_campaigndates_end: z.date({ error: "End date is required" }),
    mp_brand: z.string(),
    mp_clientcontact: z.string().min(1, "Client contact is required"),
    mp_ponumber: z.string(),
    mp_campaignbudget: z.number(),
    mbaidentifier: z.string(),
    mba_number: z.string(),
    mp_plannumber: z.string(),
    ...channelFlagSchema,
    /** Client billed on a fixed fee (`fixed_fee` on save). Independent of mp_production. */
    mp_fixedfee: z.boolean(),
    /** Extra fees inside the fee total (Q1006; `extra_fees` on save). Rows are valid when added. */
    mp_extra_fees: extraFeesSchema,
  })
  // `when` runs the date check even while a required header field is empty
  // (zod 4 skips object refinements on a failed parse otherwise).
  .refine((v) => !endIsBeforeStart(v.mp_campaigndates_start, v.mp_campaigndates_end), {
    path: ["mp_campaigndates_end"],
    message: END_BEFORE_START_MESSAGE,
    when: () => true,
  })

export type PlanFormValues = z.infer<typeof planFormSchema>

export function planFormDefaults(mode: "create" | "edit"): PlanFormValues {
  const dates = defaultCampaignDateRange()
  return {
    mp_client_name: "",
    mp_campaignstatus: "",
    mp_campaignname: "",
    mp_campaigndates_start: dates.start,
    mp_campaigndates_end: dates.end,
    mp_brand: "",
    mp_clientcontact: "",
    mp_ponumber: "",
    mp_campaignbudget: 0,
    mbaidentifier: "",
    mba_number: "",
    // Create starts at plan 1; edit fills it from the loaded version.
    mp_plannumber: mode === "create" ? "1" : "",
    ...(Object.fromEntries(Object.values(PLAN_CHANNEL_FORM_FLAG).map((flag) => [flag, false])) as Record<
      ChannelFlag,
      boolean
    >),
    mp_fixedfee: false,
    mp_extra_fees: [],
  }
}

/**
 * The form, plus `showHeaderIssues`: Save calls it first. It runs the schema
 * and puts each message under its field, then the messages clear as the
 * planner types. It never stops a save; the save's own checks do that.
 */
export function usePlanForm(mode: "create" | "edit") {
  const form = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: planFormDefaults(mode),
    shouldFocusError: false,
  })
  const { handleSubmit } = form
  const showHeaderIssues = useCallback(() => handleSubmit(() => undefined)(), [handleSubmit])
  return { form, showHeaderIssues }
}
