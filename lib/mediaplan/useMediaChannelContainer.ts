"use client"

/**
 * Shared media-channel container orchestration.
 *
 * Ports ProgDisplayContainer's ~37 hooks into one parameterized hook so
 * containers keep only their wrapper + descriptor + channel-specific JSX.
 */

import { channelSummaryTotals, lineSaveTotalMedia, parseMoney } from "@/lib/money"
import { clientFeatureOn } from "@/lib/features/client"
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, startTransition } from "react"
import { useForm, useFieldArray, useWatch, type UseFormReturn } from "react-hook-form"
import { useToast } from "@/components/ui/use-toast"
import { useMediaPlanContext } from "@/contexts/MediaPlanContext"
import { useStableHydration } from "@/hooks/useStableHydration"
import { publishMediaLineItemsIfChanged } from "@/lib/mediaplan/publishMediaLineItems"
import { ownTrackingTypeEntry } from "@/lib/delivery/trackingType"
import { allCollapsedIndices } from "@/lib/mediaplan/collapsedLineItems"
import { subscribeMediaPlanPageSaved } from "@/lib/mediaplan/expertApplyDirtyBridge"
import { useWeekStartsOn } from "@/lib/mediaplan/useWeekStartsOn"
import {
  type ContainerChannelConfig,
  buildDefaultLineItem,
  emptyChannelLineItemsDefault,
  mapHydrationToForm,
  mapFormToApi,
} from "@/lib/mediaplan/containerChannelConfig"
import { computeBurstAmounts } from "@/lib/mediaplan/burstAmounts"
import { resolveLineItemBursts } from "@/lib/mediaplan/deriveBursts"
import { dedupeInitialLineItems, initialLinesLoadKey } from "@/lib/mediaplan/dedupeInitialLineItems"
import { expertApplyClearedAdServingOverride } from "@/lib/mediaplan/adServingOverrideNotice"
import { MEDIA_TYPE_ID_CODES, buildLineItemId, nextLineFields } from "@/lib/mediaplan/lineItemIds"

export type MediaCode = (typeof MEDIA_TYPE_ID_CODES)[keyof typeof MEDIA_TYPE_ID_CODES]
import {
  assignStableLineItemNumbers,
  keepLineIdsOnReorder,
  prepareEditorLines,
  stripUnmintedLineIdentity,
} from "@/lib/mediaplan/lineItemOrder"
import { channelInvestmentByMonth } from "@/lib/mediaplan/channelInvestment"
import { tarpsOf } from "@/lib/mediaplan/televisionLine"
import { writeProductionBurstMoney } from "@/lib/mediaplan/productionLine"
import { resolveBillingBurstLineItemId } from "@/lib/billing/resolveBillingBurstLineItemId"
import type { BillingBurst } from "@/lib/billing/types"
import type { LineItem } from "@/lib/generateMediaPlan"
import { defaultMediaBurstStartDate, defaultMediaBurstEndDate } from "@/lib/date-picker-anchor"
import { coerceBurstDateLocal } from "@/lib/mediaplan/burstDate"
import {
  buildWeeklyGanttColumnsFromCampaign,
} from "@/lib/utils/weeklyGanttColumns"
import {
  cardTypesPackageQuantity,
  coerceBuyTypeWithDevWarn,
  computeDeliverableFromMedia,
  computeLoadedDeliverables,
  roundDeliverables,
} from "@/lib/mediaplan/deliverableBudget"
import {
  appendBurst,
  duplicateBurst,
  removeBurst,
  newBurstReactKey,
  stampBurstReactKeys,
} from "@/lib/mediaplan/burstOperations"

export type MediaChannelContainerHookProps = {
  clientId: string
  feePct: number
  onTotalMediaChange: (totalMedia: number, totalFee: number) => void
  onBurstsChange: (bursts: BillingBurst[]) => void
  onInvestmentChange: (investmentByMonth: any) => void
  onLineItemsChange: (items: LineItem[]) => void
  onMediaLineItemsChange: (lineItems: any[]) => void
  campaignStartDate: Date
  campaignEndDate: Date
  campaignBudget: number
  campaignId: string
  /**
   * The channel's own media type strings, or the page's `{ value, label }`
   * production types when the config takes its `mediaType` list from here
   * (`mediaTypeOptions`, W5l).
   */
  mediaTypes: Array<string | { value: string; label: string }>
  initialLineItems?: any[]
  /** Raw form lines on every change (Social's create-page line count). */
  onRawLineItemsChange?: (lineItems: unknown[]) => void
}

interface Publisher {
  id: number
  publisher_name: string
}

const formatDateString = (d?: Date | string): string => {
  if (!d) return ""

  const dateObj = d instanceof Date ? d : new Date(d)

  if (isNaN(dateObj.getTime())) {
    if (d instanceof Date && isNaN(d.getTime())) return ""
    return ""
  }

  const year = dateObj.getFullYear()
  const month = (dateObj.getMonth() + 1).toString().padStart(2, "0")
  const day = dateObj.getDate().toString().padStart(2, "0")

  return `${year}-${month}-${day}`
}

/** Billing bursts from form line items — used by debounce + Excel effects. */
export function getChannelBursts(
  form: UseFormReturn<any>,
  feePct: number,
  mbaNumber: string | undefined,
  mediaTypeIdCode: MediaCode,
  billingMediaTypeLabel: string,
  fieldKey: string,
): BillingBurst[] {
  const lineItems = form.getValues(fieldKey) || []

  return lineItems.flatMap((li: any, liIndex: number) =>
    (li.bursts || []).map((burst: any) => {
      const rawBudget = parseMoney(burst.budget) ?? 0
      const pct = feePct || 0

      const { mediaAmount, deliveryMediaAmount, feeAmount } = computeBurstAmounts({
        rawBudget,
        budgetIncludesFees: !!li.budgetIncludesFees,
        clientPaysForMedia: !!li.clientPaysForMedia,
        feePct: pct,
        buyType: li.buyType,
      })

      return {
        startDate: burst.startDate,
        endDate: burst.endDate,
        mediaAmount,
        deliveryMediaAmount,
        feeAmount,
        totalAmount: mediaAmount + feeAmount,
        mediaType: billingMediaTypeLabel,
        feePercentage: pct,
        clientPaysForMedia: li.clientPaysForMedia,
        budgetIncludesFees: li.budgetIncludesFees,
        deliverables: burst.calculatedValue ?? 0,
        buyType: li.buyType,
        noAdserving: li.noadserving,
        lineItemId: resolveBillingBurstLineItemId(
          li,
          mbaNumber,
          mediaTypeIdCode,
          liIndex,
        ),
      }
    }),
  )
}

/** The channel's own billing bursts when its config has them, else the shared shape. */
function channelBillingBursts(
  config: ContainerChannelConfig,
  form: UseFormReturn,
  feePct: number,
  mbaNumber: string | undefined,
  fieldKey: string,
): BillingBurst[] {
  if (config.billingBursts) return config.billingBursts(form, feePct, mbaNumber)
  return getChannelBursts(
    form,
    feePct,
    mbaNumber,
    config.mediaTypeIdCode as MediaCode,
    config.billingMediaTypeLabel,
    fieldKey,
  )
}

export function calculateChannelInvestmentPerMonth(
  form: UseFormReturn<any>,
  feePct: number,
  fieldKey: string,
) {
  const items = form.getValues(fieldKey) || []
  return channelInvestmentByMonth(items, feePct || 0)
}

export function useMediaChannelContainer(
  config: ContainerChannelConfig,
  props: MediaChannelContainerHookProps,
) {
  const {
    clientId,
    feePct,
    onTotalMediaChange,
    onBurstsChange,
    onInvestmentChange,
    onLineItemsChange,
    onMediaLineItemsChange,
    campaignStartDate,
    campaignEndDate,
    initialLineItems,
    onRawLineItemsChange,
  } = props

  // All channel containers use the same RHF root key today.
  const fieldKey = "lineItems"
  // Television's TARPs surface (W5h): the card's TARPs field writes each
  // burst's tarps and deliverables, so a money change only moves totals, and
  // the summary adds the bursts' TARPs.
  const tv = config.calculatedVariant === "television"
  const mediaTypeIdCode = config.mediaTypeIdCode as MediaCode

  const prevInvestmentRef = useRef<{ monthYear: string; amount: string }[]>([])
  const prevBurstsRef = useRef<BillingBurst[]>([])
  const publishersRef = useRef<Publisher[]>([])

  const [publishers, setPublishers] = useState<Publisher[]>([])
  // Options fetch must not block the line-item body; publishers populate async.
  const [isLoading, setIsLoading] = useState(false)
  const { toast } = useToast()
  const { mbaNumber } = useMediaPlanContext()
  const form = useForm<any>({
    defaultValues: {
      [fieldKey]: emptyChannelLineItemsDefault(),
      overallDeliverables: 0,
    },
  } as any)

  const {
    fields: lineItemFields,
    append: appendLineItem,
    insert: insertLineItem,
    remove: removeLineItemBase,
  } = useFieldArray({
    control: form.control,
    name: fieldKey as any,
  })

  const [collapsedLineItems, setCollapsedLineItems] = useState<Set<number>>(new Set())

  const toggleLineItemCollapsed = useCallback((i: number) => {
    setCollapsedLineItems((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }, [])

  const collapseAllLineItems = useCallback(() => {
    const items = form.getValues(fieldKey) || []
    setCollapsedLineItems(new Set(items.map((_: unknown, i: number) => i)))
  }, [form, fieldKey])

  const removeLineItem = useCallback(
    (i: number) => {
      setCollapsedLineItems((prev) => {
        const next = new Set<number>()
        prev.forEach((idx) => {
          if (idx < i) next.add(idx)
          else if (idx > i) next.add(idx - 1)
        })
        return next
      })
      removeLineItemBase(i)
    },
    [removeLineItemBase],
  )

  const standardBaselineRef = useRef("")
  const mediaLineItemsPublishFpRef = useRef("")
  const [expertRows, setExpertRows] = useState<any[]>([])
  const [expertModalOpen, setExpertModalOpen] = useState(false)
  const [expertApplyPendingPageSave, setExpertApplyPendingPageSave] = useState(false)
  useEffect(() => {
    return subscribeMediaPlanPageSaved(() => setExpertApplyPendingPageSave(false))
  }, [])

  const [expertExitConfirmOpen, setExpertExitConfirmOpen] = useState(false)
  const [expertSegmentAttention, setExpertSegmentAttention] = useState(true)
  const expertRowsBaselineRef = useRef("")
  const reorderedRef = useRef(false)
  const expertModalOpenRef = useRef(false)
  expertModalOpenRef.current = expertModalOpen

  const [weekStartsOn, setWeekStartsOn] = useWeekStartsOn()
  const expertWeekColumns = useMemo(
    () =>
      buildWeeklyGanttColumnsFromCampaign(
        campaignStartDate,
        campaignEndDate,
        weekStartsOn,
      ),
    [campaignStartDate, campaignEndDate, weekStartsOn],
  )

  useLayoutEffect(() => {
    if (!config.serializeStandardBaseline) return
    standardBaselineRef.current = config.serializeStandardBaseline(
      form.getValues(fieldKey) || [],
    )
  }, [form, config, fieldKey])

  useEffect(() => {
    const id = window.setTimeout(() => setExpertSegmentAttention(false), 2800)
    return () => window.clearTimeout(id)
  }, [])

  const handleExpertRowsChange = useCallback((next: any[]) => {
    setExpertRows(next)
  }, [])

  const openExpertModal = useCallback(() => {
    if (!config.toExpert || !config.createEmptyExpertRow || !config.serializeExpertBaseline) {
      return
    }
    // Only Radio's mapper reads the fee (a fee-inclusive load); the rest take four arguments.
    const mapped = config.toExpert(
      form.getValues(fieldKey) || [],
      expertWeekColumns,
      campaignStartDate,
      campaignEndDate,
      { feePct: feePct ?? 0 },
    )
    const weekKeys = expertWeekColumns.map((c) => c.weekKey)
    const rows =
      mapped.length > 0
        ? mapped
        : [
            config.createEmptyExpertRow(
              typeof crypto !== "undefined" && crypto.randomUUID
                ? crypto.randomUUID()
                : `${config.mediaTypeIdCode}-expert-${Date.now()}`,
              campaignStartDate,
              campaignEndDate,
              weekKeys,
            ),
          ]
    expertRowsBaselineRef.current = config.serializeExpertBaseline(rows)
    setExpertRows(rows)
    setExpertExitConfirmOpen(false)
    setExpertModalOpen(true)
  }, [
    campaignStartDate,
    campaignEndDate,
    config,
    expertWeekColumns,
    feePct,
    fieldKey,
    form,
  ])

  const dismissExpertExitConfirm = useCallback(() => {
    setExpertExitConfirmOpen(false)
  }, [])

  const confirmExpertExitWithoutSaving = useCallback(() => {
    setExpertExitConfirmOpen(false)
    collapseAllLineItems()
    setExpertModalOpen(false)
  }, [collapseAllLineItems])

  const handleModalOpenChange = useCallback(
    (open: boolean) => {
      if (open) {
        setExpertModalOpen(true)
        return
      }
      if (!config.serializeExpertBaseline) {
        collapseAllLineItems()
        setExpertModalOpen(false)
        return
      }
      const dirty =
        config.serializeExpertBaseline(expertRows) !== expertRowsBaselineRef.current
      if (!dirty) {
        collapseAllLineItems()
        setExpertModalOpen(false)
        return
      }
      setExpertExitConfirmOpen(true)
    },
    [collapseAllLineItems, config, expertRows],
  )

  const handleExpertApply = useCallback(() => {
    if (!config.fromExpert || !config.mergeFromExpert) {
      return
    }
    const prevLineItems = form.getValues(fieldKey) || []
    const feeOpts: Record<string, unknown> = {
      budgetIncludesFees: Boolean(prevLineItems[0]?.budgetIncludesFees),
    }
    if (config.expertFromFeeKey) {
      feeOpts[config.expertFromFeeKey] = feePct
    }
    const standard = config.fromExpert(
      expertRows,
      expertWeekColumns,
      campaignStartDate,
      campaignEndDate,
      feeOpts,
    )
    const merged = config.mergeFromExpert(standard, prevLineItems)
    const orderedForApply = keepLineIdsOnReorder(
      stripUnmintedLineIdentity(merged as any[]),
      mbaNumber,
      mediaTypeIdCode,
    )
    reorderedRef.current = false
    const keyedMerged = stampBurstReactKeys(orderedForApply)
    const clearedOverride = expertApplyClearedAdServingOverride(
      prevLineItems as any,
      keyedMerged as any,
    )
    form.setValue(fieldKey, keyedMerged, {
      shouldDirty: true,
      shouldValidate: false,
    })
    if (clearedOverride) {
      toast({
        title: "Ad serving overrides reset",
        description:
          "Applying expert mode reset per-burst ad serving overrides on this channel to baseline. Re-enter them on the affected bursts if needed.",
      })
    }
    if (config.serializeStandardBaseline) {
      standardBaselineRef.current = config.serializeStandardBaseline(
        form.getValues(fieldKey) || [],
      )
    }
    setExpertExitConfirmOpen(false)
    if (!config.expertApplyKeepsExpanded) collapseAllLineItems()
    setExpertApplyPendingPageSave(true)
    setExpertModalOpen(false)
  }, [
    campaignStartDate,
    campaignEndDate,
    collapseAllLineItems,
    config,
    expertRows,
    expertWeekColumns,
    feePct,
    fieldKey,
    form,
    mbaNumber,
    mediaTypeIdCode,
    toast,
  ])

  const handleDuplicateLineItem = useCallback(
    (lineItemIndex: number) => {
      const items = form.getValues(fieldKey) || []
      const source = items[lineItemIndex]

      if (!source) {
        toast({
          title: "No line item to duplicate",
          description: "Cannot duplicate a missing line item.",
          variant: "destructive",
        })
        return
      }

      const clone = {
        ...source,
        ...nextLineFields(items, mbaNumber, mediaTypeIdCode),
        bursts: (source.bursts || []).map((burst: any) => ({
          ...burst,
          startDate: coerceBurstDateLocal(burst?.startDate) ?? new Date(),
          endDate: coerceBurstDateLocal(burst?.endDate) ?? new Date(),
          calculatedValue: burst?.calculatedValue ?? 0,
          fee: burst?.fee ?? 0,
          _reactKey: newBurstReactKey(),
        })),
      }

      if (config.duplicatePlacement === "after") insertLineItem(lineItemIndex + 1, clone)
      else appendLineItem(clone)
    },
    [appendLineItem, insertLineItem, config, fieldKey, form, mbaNumber, mediaTypeIdCode, toast],
  )

  const watchedLineItems = useWatch({
    control: form.control,
    name: fieldKey as any,
    defaultValue: form.getValues(fieldKey),
  })

  const lastLoadKeyRef = useRef("")
  const ownPublishRef = useRef<unknown[] | null>(null)
  useStableHydration(
    initialLineItems,
    (loaded) => {
      let items = loaded
      if (config.dedupeOnLoad) {
        items = dedupeInitialLineItems(loaded, config.mediaTypeString, config.dedupeOnLoad)
        const loadKey = initialLinesLoadKey(items, config.dedupeOnLoad)
        if (lastLoadKeyRef.current === loadKey) return
        lastLoadKeyRef.current = loadKey
      }
      const campaignDay = config.burstDateFallback === "campaignDay"
      const now = new Date()
      const fallbackStart =
        config.burstDateFallback === "now"
          ? now
          : campaignDay
            ? defaultMediaBurstStartDate(campaignStartDate, campaignEndDate)
            : campaignStartDate || new Date()
      const fallbackEnd =
        config.burstDateFallback === "now"
          ? now
          : campaignDay
            ? defaultMediaBurstEndDate(campaignStartDate, campaignEndDate)
            : campaignEndDate || new Date()
      const bare = config.bareHydratedBursts === true
      const transformedLineItems = prepareEditorLines(items, mbaNumber, mediaTypeIdCode).map((item: any, index: number) => {
        const parsedBursts = resolveLineItemBursts(item)
        const line = {
          ...mapHydrationToForm(config.fieldMap, item),
          line_item: item.line_item ?? item.lineItem,
          lineItem: item.lineItem ?? item.line_item,
          line_item_id: item.line_item_id || item.lineItemId,
          lineItemId: item.line_item_id || item.lineItemId,
          bursts:
            parsedBursts.length > 0
              ? parsedBursts.map((burst: any) => {
                  const formBurst = {
                    budget: burst.budget || "",
                    buyAmount: burst.buyAmount || "",
                    startDate: coerceBurstDateLocal(burst.startDate) ?? fallbackStart,
                    endDate: coerceBurstDateLocal(burst.endDate) ?? fallbackEnd,
                    calculatedValue: computeLoadedDeliverables(
                      item.buy_type || item.buyType || "",
                      burst,
                      Boolean(item.budget_includes_fees || item.budgetIncludesFees),
                      feePct ?? 0,
                    ),
                  }
                  if (bare) return formBurst
                  return {
                    ...formBurst,
                    fee: burst.fee || 0,
                    adServingRatePct: burst.adServingRatePct,
                    adServingImpressions: burst.adServingImpressions,
                  }
                })
              : [
                  {
                    budget: "",
                    buyAmount: "",
                    startDate: defaultMediaBurstStartDate(campaignStartDate, campaignEndDate),
                    endDate: defaultMediaBurstEndDate(campaignStartDate, campaignEndDate),
                    ...(bare ? {} : { calculatedValue: 0, fee: 0 }),
                  },
                ],
          totalMedia: item.total_media || 0,
          totalDeliverables: item.total_deliverables || 0,
          totalFee: item.total_fee || 0,
        }
        const hydrated = config.hydrateLine
          ? config.hydrateLine(line, item, {
              feePct: feePct ?? 0,
              mbaNumber,
              campaignStartDate,
              campaignEndDate,
              index,
            })
          : line
        // S7: only a saved choice adds the key (every channel, after its own hydrate).
        return { ...hydrated, ...ownTrackingTypeEntry("trackingType", item) }
      })

      form.reset({
        [fieldKey]: stampBurstReactKeys(transformedLineItems),
        overallDeliverables: 0,
      })
      // Display-only: first paint is header rows. Form values remain in RHF
      // via reset/getValues — collapse does not affect save, totals, or billing.
      setCollapsedLineItems(allCollapsedIndices(transformedLineItems.length))
    },
    expertModalOpenRef,
    config.ownPublishEcho ? ownPublishRef : undefined,
  )

  useEffect(() => {
    const formLineItems = form.getValues(fieldKey) || []
    const stableItems = assignStableLineItemNumbers<any>(
      formLineItems,
      mbaNumber,
      mediaTypeIdCode,
    )

    const oneNetMedia = clientFeatureOn("one_net_media")
    const transformedLineItems = stableItems.map((lineItem, index) => {
      const totalMedia = lineSaveTotalMedia(lineItem, feePct, oneNetMedia)

      const row = {
        media_plan_version: 0,
        mba_number: mbaNumber || "",
        mp_client_name: "",
        mp_plannumber: "",
        ...mapFormToApi(config.fieldMap, lineItem),
        line_item_id: lineItem.line_item_id,
        bursts: lineItem.bursts,
        feePct: feePct || 0,
        line_item: lineItem.line_item,
        totalMedia: totalMedia,
      }
      const saved = config.saveLine
        ? config.saveLine(row, lineItem, {
            feePct: feePct || 0,
            mbaNumber,
            campaignStartDate,
            campaignEndDate,
            index,
          })
        : row
      // S7: lands in line_items.attrs; a line with no choice saves as before.
      return { ...saved, ...ownTrackingTypeEntry("tracking_type", lineItem) }
    })

    publishMediaLineItemsIfChanged(
      mediaLineItemsPublishFpRef,
      transformedLineItems,
      (items) => {
        ownPublishRef.current = items
        startTransition(() => {
          onMediaLineItemsChange(items)
        })
      },
    )
  }, [
    watchedLineItems,
    mbaNumber,
    feePct,
    form,
    onMediaLineItemsChange,
    fieldKey,
    mediaTypeIdCode,
    config,
    campaignStartDate,
    campaignEndDate,
  ])

  const overallTotals = useMemo(() => {
    const source = watchedLineItems || []
    const money = channelSummaryTotals(source, feePct || 0)

    const lineItemTotals = source.map((lineItem: any, index: number) => {
      let lineDeliverables = 0
      ;(lineItem.bursts || []).forEach((burst: any) => {
        // The bonus input writes a string; sum numbers, never concatenate.
        lineDeliverables += tv
          ? tarpsOf(burst)
          : config.cardDeliverables
          ? config.cardDeliverables(burst, lineItem.buyType, Boolean(lineItem.budgetIncludesFees), feePct || 0)
          : Number.parseFloat(String(burst.calculatedValue ?? 0)) || 0
      })
      const row = money.lines[index]

      const dimensions: Record<string, string> = {}
      for (const [label, camel] of Object.entries(config.summaryDimensions)) {
        dimensions[label] = lineItem[camel] || ""
      }

      return {
        // The card's own number (its heading reads the same). Apply stamps
        // `position`, and a Remove or Duplicate after it leaves the stamps stale (F5).
        index: index + 1,
        deliverables: lineDeliverables,
        media: row.media,
        fee: row.fee,
        totalCost: row.totalCost,
        buyType: lineItem.buyType || "",
        dimensions,
        bursts: row.bursts,
      }
    })

    return {
      lineItemTotals,
      overallMedia: money.overallMedia,
      overallFee: money.overallFee,
      overallCost: money.overallCost,
    }
  }, [watchedLineItems, feePct, config, tv])

  const handleLineItemValueChange = useCallback(
    (_lineItemIndex: number) => {
      const lineItems = form.getValues(fieldKey) || []
      const money = channelSummaryTotals(lineItems, feePct || 0)
      onTotalMediaChange(money.overallMedia, money.overallFee)
    },
    [form, feePct, onTotalMediaChange, fieldKey],
  )

  const handleBuyTypeChange = useCallback(
    (lineItemIndex: number, value: string) => {
      form.setValue(`${fieldKey}.${lineItemIndex}.buyType`, value)

      // Bonus zeroes the money; package inclusions too, except on Television.
      if (value === "bonus" || (value === "package_inclusions" && !tv)) {
        const currentBursts = form.getValues(`${fieldKey}.${lineItemIndex}.bursts`) || []
        const zeroedBursts = currentBursts.map((burst: any) => ({
          ...burst,
          budget: "0",
          buyAmount: "0",
          calculatedValue: burst.calculatedValue ?? 0,
        }))

        form.setValue(`${fieldKey}.${lineItemIndex}.bursts`, zeroedBursts, {
          shouldDirty: true,
        })
      }

      // S3 (`card_package_quantity`): the old buy type's deliverables are not a
      // package quantity; the planner types it (Television keeps its TARPs).
      if (value === "package" && !tv && cardTypesPackageQuantity()) {
        const currentBursts = form.getValues(`${fieldKey}.${lineItemIndex}.bursts`) || []
        form.setValue(
          `${fieldKey}.${lineItemIndex}.bursts`,
          currentBursts.map((burst: any) => ({ ...burst, calculatedValue: 0 })),
          { shouldDirty: true },
        )
      }

      handleLineItemValueChange(lineItemIndex)
    },
    [form, handleLineItemValueChange, fieldKey, tv],
  )

  /**
   * Production's card (W5l): a burst's money is its cost x quantity, written
   * to the standard money keys. A `rate` also writes every burst's cost.
   */
  const writeCostQuantityMoney = useCallback(
    (lineItemIndex: number, rate?: string) => {
      writeProductionBurstMoney(form, fieldKey, lineItemIndex, rate)
      handleLineItemValueChange(lineItemIndex)
    },
    [form, fieldKey, handleLineItemValueChange],
  )

  const handleValueChange = useCallback(
    (lineItemIndex: number, burstIndex: number, budgetIncludesFeesOverride?: boolean) => {
      if (config.costQuantityBursts) return writeCostQuantityMoney(lineItemIndex)
      // The card's TARPs field writes Television's deliverables; only totals move here.
      if (tv) return handleLineItemValueChange(lineItemIndex)
      const burst = form.getValues(`${fieldKey}.${lineItemIndex}.bursts.${burstIndex}`)
      const lineItem = form.getValues(`${fieldKey}.${lineItemIndex}`)
      const valuePath = `${fieldKey}.${lineItemIndex}.bursts.${burstIndex}.calculatedValue`
      if (config.cardDeliverables) {
        const next = config.cardDeliverables(
          burst,
          form.getValues(`${fieldKey}.${lineItemIndex}.buyType`),
          budgetIncludesFeesOverride ?? Boolean(lineItem?.budgetIncludesFees),
          feePct || 0,
        )
        if (Math.abs((Number(form.getValues(valuePath)) || 0) - next) > 1e-6) {
          form.setValue(valuePath, next, { shouldValidate: false, shouldDirty: false })
          handleLineItemValueChange(lineItemIndex)
        }
        return
      }
      const rawBudget = parseMoney(burst?.budget) ?? 0
      const budgetIncludesFees =
        budgetIncludesFeesOverride ?? Boolean(lineItem?.budgetIncludesFees)
      // A saved burst can hold a number (C-334): read it as its value.
      const buyAmount = parseFloat(String(burst?.buyAmount ?? "").replace(/[^0-9.]/g, "") || "1")
      const buyTypeRaw = form.getValues(`${fieldKey}.${lineItemIndex}.buyType`)

      const buyTypeLower = String(buyTypeRaw || "").toLowerCase()
      if (
        buyTypeLower === "bonus" ||
        buyTypeLower === "package_inclusions" ||
        (buyTypeLower === "package" && (!config.cardDerivesPackage || cardTypesPackageQuantity()))
      ) {
        return
      }

      const bt = coerceBuyTypeWithDevWarn(
        String(buyTypeRaw || ""),
        `${config.mediaTypeString}.handleValueChange`,
      )
      const rawCalculated = computeDeliverableFromMedia({
        buyType: bt,
        rawBudget,
        buyAmount,
        budgetIncludesFees,
        feePct: feePct || 0,
      })
      if (Number.isNaN(rawCalculated)) return
      const rounded = config.deliverableRoundingPolicy === "rounded"
      const calculatedValue = rounded ? roundDeliverables(bt, rawCalculated) : rawCalculated

      const currentValue = form.getValues(
        `${fieldKey}.${lineItemIndex}.bursts.${burstIndex}.calculatedValue`,
      )
      // Rounded channels compare as numbers, as Digital Audio did (W5c): a
      // saved "120" is not rewritten as 120.
      const changed = rounded
        ? Math.abs((Number(currentValue) || 0) - calculatedValue) > 1e-6
        : currentValue !== calculatedValue
      if (changed && !isNaN(calculatedValue)) {
        form.setValue(
          `${fieldKey}.${lineItemIndex}.bursts.${burstIndex}.calculatedValue`,
          calculatedValue,
          {
            shouldValidate: false,
            shouldDirty: false,
          },
        )

        handleLineItemValueChange(lineItemIndex)
      }
    },
    [feePct, form, handleLineItemValueChange, fieldKey, config, tv, writeCostQuantityMoney],
  )

  const handleAppendBurst = useCallback(
    (lineItemIndex: number) => {
      appendBurst({
        form,
        fieldKey,
        lineItemIndex,
        campaignStartDate,
        campaignEndDate,
        onAfter: handleLineItemValueChange,
        toast: toast as Parameters<typeof appendBurst>[0]["toast"],
        makeBurst: config.newBurst,
      })
    },
    [form, handleLineItemValueChange, toast, campaignStartDate, campaignEndDate, fieldKey, config],
  )

  const handleDuplicateBurst = useCallback(
    (lineItemIndex: number) => {
      duplicateBurst({
        form,
        fieldKey,
        lineItemIndex,
        onAfter: handleLineItemValueChange,
        toast: toast as Parameters<typeof duplicateBurst>[0]["toast"],
      })
    },
    [form, handleLineItemValueChange, toast, fieldKey],
  )

  const handleRemoveBurst = useCallback(
    (lineItemIndex: number, burstIndex: number) => {
      removeBurst({
        form,
        fieldKey,
        lineItemIndex,
        burstIndex,
        onAfter: handleLineItemValueChange,
        toast: toast as Parameters<typeof removeBurst>[0]["toast"],
      })
    },
    [form, handleLineItemValueChange, toast, fieldKey],
  )

  const getDeliverablesLabel = useCallback((buyType: string) => {
    if (!buyType) return "Deliverables"

    switch (buyType.toLowerCase()) {
      case "cpc":
        return "Clicks"
      case "cpv":
        return "Views"
      case "cpm":
        return "Impressions"
      case "fixed_cost":
        return "Fixed Fee"
      case "cpt":
        return "TARPs"
      // V90 A: spots and package read as Radio and Cinema named them.
      case "spots":
        return "Spots"
      case "package":
        return "Package"
      case "insertions":
        return "Insertions"
      case "panels":
        return "Panels"
      // Q84: bonus and package inclusions lines read as the old containers named them.
      case "bonus":
        return "Bonus"
      case "package_inclusions":
        return "Package Inclusions"
      default:
        return "Deliverables"
    }
  }, [])

  useEffect(() => {
    const fetchPublishers = async () => {
      try {
        if (publishersRef.current.length > 0) {
          setPublishers(publishersRef.current)
          setIsLoading(false)
          return
        }

        if (!config.fetchPublishers) {
          setPublishers([])
          setIsLoading(false)
          return
        }

        const fetchedPublishers = await config.fetchPublishers()
        publishersRef.current = fetchedPublishers
        setPublishers(fetchedPublishers)
      } catch (error: any) {
        toast({
          title: "Error loading publishers",
          description: error.message,
          variant: "destructive",
        })
      } finally {
        setIsLoading(false)
      }
    }

    fetchPublishers()
  }, [clientId, toast, config])

  useEffect(() => {
    startTransition(() => {
      onTotalMediaChange(overallTotals.overallMedia, overallTotals.overallFee)
    })
  }, [overallTotals.overallFee, overallTotals.overallMedia, onTotalMediaChange])

  useEffect(() => {
    const calculatedBursts = channelBillingBursts(config, form, feePct || 0, mbaNumber, fieldKey)
    let burstIndex = 0

    const items: LineItem[] = (form.getValues(fieldKey) || []).flatMap(
      (lineItem: any, lineItemIndex: number) =>
        (lineItem.bursts || []).map((burst: any) => {
          const computedBurst = calculatedBursts[burstIndex++]
          const mediaAmount = computedBurst
            ? computedBurst.mediaAmount
            : parseFloat(String(burst.budget).replace(/[^0-9.-]+/g, "")) || 0
          // The line's stored id, as save and billing carry it: the naming
          // workbook prints it as the last token of every trafficked name (C-340).
          const lineNumber = lineItemIndex + 1
          const lineItemId =
            String(lineItem.line_item_id ?? lineItem.lineItemId ?? "").trim() ||
            buildLineItemId(mbaNumber, mediaTypeIdCode, lineNumber)
          const keepsQuantity =
            config.excelPackageKeepsQuantity &&
            String(lineItem.buyType || "").toLowerCase() === "package"
          const recomputedDeliverable = keepsQuantity ? NaN : computeDeliverableFromMedia({
            buyType: lineItem.buyType as Parameters<
              typeof computeDeliverableFromMedia
            >[0]["buyType"],
            rawBudget: parseFloat(String(burst.budget).replace(/[^0-9.-]+/g, "")) || 0,
            buyAmount:
              parseFloat(String(burst.buyAmount ?? burst.budget).replace(/[^0-9.-]+/g, "")) ||
              0,
            budgetIncludesFees: !!lineItem.budgetIncludesFees,
            feePct: feePct || 0,
          })
          const deliverableForExcel = Number.isNaN(recomputedDeliverable)
            ? (burst.calculatedValue ?? 0)
            : recomputedDeliverable

          const row = {
            market: lineItem.market,
            platform: lineItem.platform,
            ...(config.sites ? { site: lineItem.site } : {}),
            bidStrategy: lineItem.bidStrategy,
            targeting: lineItem.creativeTargeting,
            creative: lineItem.creative,
            startDate: formatDateString(burst.startDate),
            endDate: formatDateString(burst.endDate),
            deliverables: deliverableForExcel,
            buyingDemo: lineItem.buyingDemo,
            buyType: lineItem.buyType,
            deliverablesAmount: burst.budget,
            grossMedia: String(mediaAmount),
            clientPaysForMedia: lineItem.clientPaysForMedia ?? false,
            ...(config.excelLineIds === false
              ? {}
              : {
                  line_item_id: lineItemId,
                  lineItemId,
                  line_item: lineNumber,
                  buyAmount: burst.buyAmount ?? burst.budget,
                }),
          }
          if (!config.excelRow) return row
          return config.excelRow(row, lineItem, burst, {
            feePct: feePct || 0,
            mbaNumber,
            campaignStartDate,
            campaignEndDate,
            index: lineItemIndex,
          }) as unknown as LineItem
        }),
    )

    startTransition(() => {
      onLineItemsChange(items)
    })
  }, [
    watchedLineItems,
    feePct,
    form,
    mbaNumber,
    onLineItemsChange,
    fieldKey,
    mediaTypeIdCode,
    config,
    campaignStartDate,
    campaignEndDate,
  ])

  useEffect(() => {
    onRawLineItemsChange?.(form.getValues(fieldKey) || [])
  }, [watchedLineItems, form, fieldKey, onRawLineItemsChange])

  useEffect(() => {
    const timeoutId = setTimeout(() => {
      const investmentByMonth = calculateChannelInvestmentPerMonth(form, feePct || 0, fieldKey)
      const bursts = channelBillingBursts(config, form, feePct || 0, mbaNumber, fieldKey)

      const hasInvestmentChanges =
        JSON.stringify(investmentByMonth) !== JSON.stringify(prevInvestmentRef.current)
      const hasBurstChanges = JSON.stringify(bursts) !== JSON.stringify(prevBurstsRef.current)

      if (hasInvestmentChanges) {
        onInvestmentChange(investmentByMonth)
        prevInvestmentRef.current = investmentByMonth
      }

      if (hasBurstChanges) {
        onBurstsChange(bursts)
        prevBurstsRef.current = bursts

        let totalMedia = 0
        let totalFee = 0

        bursts.forEach((burst) => {
          totalMedia += burst.mediaAmount
          totalFee += burst.feeAmount
        })
        void totalMedia
        void totalFee
      }
    }, 300)

    return () => clearTimeout(timeoutId)
  }, [
    watchedLineItems,
    feePct,
    form,
    onBurstsChange,
    onInvestmentChange,
    fieldKey,
    mbaNumber,
    config,
  ])

  return {
    form,
    lineItemFields,
    appendLineItem,
    removeLineItem,
    collapsedLineItems,
    toggleLineItemCollapsed,
    collapseAllLineItems,
    expertModalOpen,
    expertExitConfirmOpen,
    expertRows,
    expertWeekColumns,
    weekStartsOn,
    setWeekStartsOn,
    expertApplyPendingPageSave,
    expertSegmentAttention,
    openExpertModal,
    handleExpertApply,
    handleModalOpenChange,
    dismissExpertExitConfirm,
    confirmExpertExitWithoutSaving,
    handleExpertRowsChange,
    handleDuplicateLineItem,
    handleBuyTypeChange,
    handleValueChange,
    writeCostQuantityMoney,
    handleAppendBurst,
    handleDuplicateBurst,
    handleRemoveBurst,
    getDeliverablesLabel,
    overallTotals,
    publishers,
    isLoading,
    watchedLineItems,
    toast,
    mbaNumber,
    reorderedRef,
    feePct,
    fieldKey,
    config,
  }
}
