import { PLAN_CHANNEL_FORM_FLAG, type PlanChannelKey } from "./planChannels"
import type { PageField } from "./planFormChrome"

/**
 * AVA's page context for both plan pages (S3 batch 5): the header fields, a
 * toggle per channel, and the enabled channels as labels and as media
 * container fetch keys (`MEDIA_CONTAINER_ENDPOINTS`, which AVA's container
 * tools filter on). Create also offers the client as a pick list; edit adds
 * the MBA number and version.
 */

const FETCH_KEY_BY_BILLING_KEY: Partial<Record<PlanChannelKey, string>> = {
  digiDisplay: "digitalDisplay",
  digiAudio: "digitalAudio",
  digiVideo: "digitalVideo",
}

/** Form flag (`mp_digidisplay`) to media container fetch key (`digitalDisplay`). */
export const PLAN_CHANNEL_FETCH_KEY: Readonly<Record<string, string>> = Object.fromEntries(
  (Object.entries(PLAN_CHANNEL_FORM_FLAG) as Array<[PlanChannelKey, string]>).map(([key, flag]) => [
    flag,
    FETCH_KEY_BY_BILLING_KEY[key] ?? key,
  ])
)

export type PlanPageContext = {
  route: { pathname: string; clientSlug?: string; mbaSlug?: string }
  fields: PageField[]
  generatedAt: string
  entities: {
    clientSlug?: string
    clientName?: string
    mbaNumber?: string
    campaignName?: string
    mediaTypes?: string[]
    versionNumber?: number
    enabledMediaTypes?: string[]
  }
  pageText: { title: string; headings: string[]; breadcrumbs: string[] }
}

export function buildPlanPageContext(args: {
  mode: "create" | "edit"
  values: Record<string, unknown>
  clientName: string | undefined
  clientSlug: string | undefined
  /** The page's channel toggles; Fixed Fee is not a channel and is left out. */
  toggles: ReadonlyArray<{ name: string; label: string }>
  /** Create: the client pick list. */
  clientOptions?: readonly string[]
  pathname: string | null | undefined
  /** Edit. */
  mbaNumber?: string
  versionNumber?: number
}): PlanPageContext {
  const { mode, values, clientName, clientSlug, mbaNumber, versionNumber } = args
  const toggles = args.toggles.filter((medium) => medium.name !== "mp_fixedfee")
  const enabled = toggles.filter((medium) => Boolean(values[medium.name]))
  const enabledMediaTypes = enabled
    .map((medium) => PLAN_CHANNEL_FETCH_KEY[medium.name])
    .filter((key): key is string => Boolean(key))

  const clientField: PageField[] = args.clientOptions
    ? [
        {
          id: "mp_client_name",
          label: "Client Name",
          type: "enum",
          value: clientName,
          editable: true,
          semanticType: "client_name",
          group: "client",
          source: "ui",
          options: args.clientOptions.map((name) => ({ label: name, value: name })),
          validation: { required: true },
        },
      ]
    : []
  const baseFields: PageField[] = [
    {
      id: "mp_campaignname",
      label: "Campaign Name",
      type: "string",
      value: values.mp_campaignname,
      editable: true,
      semanticType: "campaign_name",
      group: "campaign",
      source: "ui",
      validation: { required: true },
    },
    {
      id: "mp_brand",
      label: "Brand",
      type: "string",
      value: values.mp_brand,
      editable: true,
      semanticType: "brand",
      group: "campaign",
      source: "ui",
    },
    {
      id: "mp_campaigndates_start",
      label: "Campaign Start Date",
      type: "date",
      value: values.mp_campaigndates_start,
      editable: true,
      semanticType: "date",
      group: "campaign",
      source: "ui",
      validation: { required: true },
    },
    {
      id: "mp_campaigndates_end",
      label: "Campaign End Date",
      type: "date",
      value: values.mp_campaigndates_end,
      editable: true,
      semanticType: "date",
      group: "campaign",
      source: "ui",
      validation: { required: true },
    },
    {
      id: "mp_clientcontact",
      label: "Client Contact",
      type: "string",
      value: values.mp_clientcontact,
      editable: true,
      semanticType: "client_contact",
      group: "client",
      source: "ui",
      validation: { required: true },
    },
    {
      id: "mp_ponumber",
      label: "PO Number",
      type: "string",
      value: values.mp_ponumber,
      editable: true,
      semanticType: "po_number",
      group: "campaign",
      source: "ui",
    },
    {
      id: "mp_campaignbudget",
      label: "Campaign Budget",
      type: "number",
      value: values.mp_campaignbudget,
      editable: true,
      semanticType: "budget",
      group: "campaign",
      source: "ui",
    },
  ]
  const toggleFields: PageField[] = toggles.map((medium) => ({
    id: medium.name,
    label: medium.label,
    type: "boolean",
    value: values[medium.name],
    editable: true,
    semanticType: "boolean_toggle",
    group: "media_types",
    source: "ui",
  }))

  const campaign = typeof values.mp_campaignname === "string" ? values.mp_campaignname.trim() : ""
  const title = mode === "create" ? "Create a campaign." : campaign ? `Edit ${campaign}.` : "Edit."
  return {
    route: { pathname: args.pathname || "", clientSlug, ...(mode === "edit" ? { mbaSlug: mbaNumber } : {}) },
    fields: [...clientField, ...baseFields, ...toggleFields],
    generatedAt: new Date().toISOString(),
    entities: {
      clientSlug,
      clientName,
      ...(mode === "edit" ? { mbaNumber } : {}),
      campaignName: typeof values.mp_campaignname === "string" ? values.mp_campaignname : undefined,
      mediaTypes: enabled.map((medium) => medium.label),
      ...(versionNumber !== undefined ? { versionNumber } : {}),
      ...(enabledMediaTypes.length ? { enabledMediaTypes } : {}),
    },
    pageText: {
      title,
      headings: [title],
      breadcrumbs: ["Media Plans", mode === "create" ? "Create" : "Edit"],
    },
  }
}
