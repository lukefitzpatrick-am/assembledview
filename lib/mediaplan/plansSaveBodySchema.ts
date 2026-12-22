/**
 * Zod body for POST /api/plans/save. The route handler parses with this
 * schema — unknown keys are stripped. Tests import this, not the route,
 * so they can prove optional keys survive without booting Auth0.
 */
import { z } from "zod"

import { LINE_CHANNELS } from "@/db/schema"
import { isTrackingType } from "@/lib/delivery/trackingType"
import { extraFeesSchema } from "@/lib/mediaplan/extraFees"

const monthAmountSchema = z.object({
  month: z.string().min(1),
  amount: z.number(),
})

const overrideSchema = z.object({
  mode: z.enum(["auto", "manual"]),
  reason: z.enum(["prepayment", "client_terms", "manual"]).optional(),
  months: z.array(monthAmountSchema),
  dateBasis: z.string(),
})

const feeOverrideSchema = z.object({
  mode: z.literal("manual"),
  reason: z.enum(["prepayment", "client_terms", "manual"]).optional(),
  months: z.array(monthAmountSchema),
  dateBasis: z.string(),
  component: z.literal("fee").optional(),
})

const adServingOverrideSchema = z.object({
  mode: z.literal("manual"),
  reason: z.enum(["prepayment", "client_terms", "manual"]).optional(),
  months: z.array(monthAmountSchema),
  dateBasis: z.string(),
  component: z.literal("adserving").optional(),
})

const lineItemSchema = z.object({
  lineItemId: z.string().min(1),
  channel: z.enum(LINE_CHANNELS as unknown as [string, ...string[]]),
  position: z.number().int().nullable().optional(),
  market: z.string().nullable().optional(),
  buyingDemo: z.string().nullable().optional(),
  // "" / "  " become null at the boundary. Production lines are legitimately null.
  buyType: z
    .string()
    .nullable()
    .optional()
    .transform((v) => v?.trim() || null),
  publisher: z.string().nullable().optional(),
  platform: z.string().nullable().optional(),
  bidStrategy: z.string().nullable().optional(),
  fixedCostMedia: z.boolean().nullable().optional(),
  /** B23: fixed cost from this Melbourne date. The route normalises it. */
  fixedCostFrom: z.string().nullable().optional(),
  clientPaysForMedia: z.boolean().nullable().optional(),
  budgetIncludesFees: z.boolean().nullable().optional(),
  noAdserving: z.boolean().nullable().optional(),
  bursts: z.unknown(),
  // S7: a tracking type, when present, is one of the four (both spellings the resolver reads).
  attrs: z
    .record(z.string(), z.unknown())
    .refine(
      (a) =>
        (a.tracking_type === undefined || isTrackingType(a.tracking_type)) &&
        (a.trackingType === undefined || isTrackingType(a.trackingType)),
      { message: "attrs.tracking_type must be tracked, supplier_reported, assumed or not_tracked" },
    )
    .nullable()
    .optional(),
  mediaType: z.string().min(1),
  rate: z.number(),
  enteredAmount: z.number(),
  feePct: z.number().optional(),
  approval: z.enum(["approved", "excluded"]).optional(),
  label: z.string().optional(),
  billingOverride: overrideSchema.optional(),
  feeOverride: feeOverrideSchema.optional(),
  adServingOverride: adServingOverrideSchema.optional(),
})

const ensureMasterSchema = z.object({
  mbaNumber: z.string().min(1),
  mpClientName: z.string().nullable().optional(),
  campaignName: z.string().nullable().optional(),
  campaignStatus: z.string().nullable().optional(),
  campaignStartDate: z.string().nullable().optional(),
  campaignEndDate: z.string().nullable().optional(),
  campaignBudgetCents: z.number().int().nullable().optional(),
  clientId: z.number().int().positive().nullable().optional(),
})

export const plansSaveBodySchema = z.object({
  /** 0 only with `validateOnly` (create's first save, before a master exists). */
  masterId: z.number().int().nonnegative(),
  /**
   * C-318: run the body refusals (buy type, burst dates, publisher guard,
   * fixed cost date) and write nothing. Create's first save asks this before
   * it writes the master, so a server refusal leaves no master behind.
   */
  validateOnly: z.literal(true).optional(),
  mbaNumber: z.string().min(1),
  versionNumber: z.number().int().positive(),
  mode: z.enum(["draft", "new_version", "publish"]),
  campaignName: z.string().nullable().optional(),
  campaignStatus: z.string().nullable().optional(),
  campaignStartDate: z.string().nullable().optional(),
  campaignEndDate: z.string().nullable().optional(),
  brand: z.string().nullable().optional(),
  clientContact: z.string().nullable().optional(),
  poNumber: z.string().nullable().optional(),
  campaignBudgetCents: z.number().int().nullable().optional(),
  fixedFee: z.boolean().nullable().optional(),
  extraFees: extraFeesSchema.optional(),
  channelFlags: z.record(z.string(), z.unknown()).nullable().optional(),
  mediaPlanFile: z.unknown().optional(),
  mbaPdfFile: z.unknown().optional(),
  aaMediaPlanFile: z.unknown().optional(),
  lineItems: z.array(lineItemSchema),
  feeLoading: z.record(z.string(), z.number()),
  feeSnapshot: z.record(z.string(), z.unknown()).optional(),
  adservaudio: z.number().optional(),
  adservvideo: z.number().optional(),
  adservdisplay: z.number().optional(),
  adservimp: z.number().optional(),
  /**
   * Client MBA scope for this save. `lineItemIds` null = all lines in;
   * `[]` = none. `monthYears` null = all billing months.
   */
  mbaScope: z
    .object({
      lineItemIds: z.array(z.string()).nullable(),
      monthYears: z.array(z.string()).nullable(),
    })
    .optional(),
  /**
   * @deprecated Prefer `mbaScope.monthYears`. Still accepted for one release
   * and mapped onto `mbaScope.monthYears` when `mbaScope` is absent.
   */
  selectedMonthYears: z.array(z.string()).optional(),
  /** O4 — working billing snapshot for AUTO correction toast (not authoritative). */
  clientBillingSchedulePreview: z.array(z.any()).optional().nullable(),
  /**
   * MB-25 — override REPLACE-SET intent.
   * authoritative:true only after a successful billing_overrides GET.
   * Missing → treated as not authoritative (skip REPLACE-SET).
   */
  billingOverrides: z
    .object({
      authoritative: z.boolean(),
      clearedLineIds: z.array(z.string()),
    })
    .optional()
    .nullable(),
  /** Safety net only (X9): master should already exist from POST /api/mediaplans. */
  ensureMaster: ensureMasterSchema.optional(),
  /** PC7: version this cut is forked from (loaded editor version). */
  baseVersionId: z.number().int().positive().optional().nullable(),
  /**
   * Staged ingest to complete after a successful save. Optional — ordinary
   * saves omit it. Zod must not strip this (C-21 class trap).
   */
  ingestStageId: z.string().min(1).optional(),
  /**
   * SV-1: published pointer the editor saw at load. Stale-base 409 compares
   * this to the current pointer — not `baseVersionId` (the version being forked).
   * Null on create.
   */
  tipVersionIdAtLoad: z.number().int().positive().optional().nullable(),
  /** S2 A: what happens to invoiced months this publish changes (after a 409 asked). */
  billedMonthsChoice: z.enum(["keep", "credit"]).optional().nullable(),
})
