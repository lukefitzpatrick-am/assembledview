/**
 * Edit client form: schema, defaults and PUT payload.
 *
 * Every optional field accepts a DB null. Null becomes undefined before
 * validation, so a column that was never filled in can't block a save.
 * Undefined keys are left out of the JSON body, and the PUT route drops
 * null / "" values, so a save never writes a column the user didn't fill in.
 *
 * The 12 channel fees from 0113 (B22) are the exception: a box the admin
 * clears is sent as null, and the write path clears the column. They are in
 * the body only for an admin with the switch channel_client_fees on.
 *
 * The legacy platform id columns (idgoogleads ... idshopify) are not part of
 * this form. Platform accounts live in PlatformAccountsSection. The columns
 * stay in the DB because creative (idmeta = Meta page id) and Ava summaries
 * still read them, so the payload never carries them.
 */
import * as z from "zod"
import { ABN_FORMAT_MESSAGE, isAbnBlankOrElevenDigits, normalizeAbn } from "./abn"
import { DEFAULT_CLIENT_BRAND_COLOUR } from "./brandColour"
import { clientFeeFormRows } from "@/lib/finance/clientFeeChannels"

export const LEGACY_PLATFORM_ID_FIELDS = [
  "idgoogleads",
  "idmeta",
  "idcm360",
  "iddv360",
  "idtiktok",
  "idlinkedin",
  "idpinterest",
  "idquantcast",
  "idtaboola",
  "idsnapchat",
  "idbing",
  "idvistar",
  "idga4",
  "idmerchantcentre",
  "idshopify",
] as const

export const BRAIN_LINK_FIELDS = [
  "website",
  "facebook_url",
  "instagram_url",
  "linkedin_url",
  "tiktok_url",
  "client_brain",
] as const

export const CLIENT_STATES = ["NSW", "VIC", "QLD", "SA", "WA", "TAS", "ACT"] as const

/** Admin-only fields: never in a non-admin payload. */
export const ADMIN_ONLY_FIELDS = ["is_test_client"] as const

export const TEST_CLIENT_LABEL = "Test or internal client"
export const TEST_CLIENT_HELP = "Leaves this client out of finance checks like the true-up."

/**
 * Runs `prep` before `inner`. The cast keeps the inner schema's types, so the
 * form's value types don't widen to `unknown`.
 */
function withPreprocess<T extends z.ZodType>(prep: (value: unknown) => unknown, inner: T): T {
  return z.preprocess(prep, inner) as unknown as T
}

const nullToUndefined = (value: unknown) => (value === null ? undefined : value)

const blankToUndefined = (value: unknown) =>
  value === null || (typeof value === "string" && value.trim() === "") ? undefined : value

/** null / "" / NaN → undefined; numeric strings → numbers. */
const toOptionalNumber = (value: unknown) => {
  if (value === null || value === undefined) return undefined
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed === "") return undefined
    const n = Number(trimmed)
    return Number.isFinite(n) ? n : value
  }
  if (typeof value === "number" && Number.isNaN(value)) return undefined
  return value
}

/** The postcode input writes 0 when empty, and some rows hold "0". Treat both as unset. */
const toOptionalPostcode = (value: unknown) => {
  const n = toOptionalNumber(value)
  return n === 0 ? undefined : n
}

const optionalString = withPreprocess(nullToUndefined, z.string().optional())

const optionalNumber = (inner: z.ZodNumber) => withPreprocess(toOptionalNumber, inner.optional())

const optionalBoolean = withPreprocess(nullToUndefined, z.boolean().optional())

const optionalEmail = withPreprocess(
  nullToUndefined,
  z.string().email("Use an email address, like name@company.com.au.").optional().or(z.literal(""))
)

/** Q862: digits with spaces, +, brackets or dashes, 8 to 15 digits; blank is fine. */
const PHONE_FORMAT_MESSAGE = "Use a phone number, like 0412 345 678 or +61 412 345 678."
export function isPhoneBlankOrValid(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (!/^\+?[\d\s()-]+$/.test(trimmed)) return false
  const digits = trimmed.replace(/\D/g, "").length
  return digits >= 8 && digits <= 15
}
const optionalPhone = withPreprocess(
  (value) => (value === null ? undefined : typeof value === "number" ? String(value) : value),
  z.string().refine(isPhoneBlankOrValid, { message: PHONE_FORMAT_MESSAGE }).optional()
)

/** Empty string or a parseable URL (protocol optional — https:// is assumed). */
const optionalUrlOrEmpty = withPreprocess(
  nullToUndefined,
  z
    .string()
    .optional()
    .or(z.literal(""))
    .superRefine((val, ctx) => {
      if (val == null || val.trim() === "") return
      const trimmed = val.trim()
      const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
      try {
        new URL(candidate)
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Must be a valid URL or empty",
        })
      }
    })
)

const percentFee = () => optionalNumber(z.number().min(0).max(100))

/** One percent field per fee column, in the order given. */
function percentFeeShape<K extends string>(fields: readonly K[]): Record<K, ReturnType<typeof percentFee>> {
  return Object.fromEntries(fields.map((field) => [field, percentFee()])) as Record<K, ReturnType<typeof percentFee>>
}

/** The 8 original fee fields in client form order. */
export const LEGACY_FEE_FORM_FIELDS = clientFeeFormRows("legacy").map((row) => row.field)

/**
 * The 12 fee fields from 0113 (B22) in client form order. Admin only, and
 * only with the switch channel_client_fees on.
 */
export const CHANNEL_FEE_FORM_FIELDS = clientFeeFormRows("0113").map((row) => row.field)

/**
 * A 0113 fee that can be cleared (decision B22 Q2). undefined: not touched,
 * left out of the PUT. null or blank: clear the column (0%, or the Content
 * Creator rate for Influencers). Never turns a blank into 0.
 */
const toClearableFee = (value: unknown) => {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed === "") return null
    const n = Number(trimmed)
    return Number.isFinite(n) ? n : value
  }
  if (typeof value === "number" && Number.isNaN(value)) return null
  return value
}

const clearablePercentFee = () =>
  withPreprocess(toClearableFee, z.number().min(0).max(100).nullable().optional())

function clearablePercentFeeShape<K extends string>(
  fields: readonly K[]
): Record<K, ReturnType<typeof clearablePercentFee>> {
  return Object.fromEntries(fields.map((field) => [field, clearablePercentFee()])) as Record<
    K,
    ReturnType<typeof clearablePercentFee>
  >
}
const nonNegative = () => optionalNumber(z.number().nonnegative())

export const clientEditSchema = z.object({
  id: z.number(),
  clientname_input: z.string().min(1, "Client name is required"),
  mbaidentifier: z.string().min(1, "MBA Identifier is required"),
  clientcategory: optionalString,
  website: optionalUrlOrEmpty,
  facebook_url: optionalUrlOrEmpty,
  instagram_url: optionalUrlOrEmpty,
  linkedin_url: optionalUrlOrEmpty,
  tiktok_url: optionalUrlOrEmpty,
  client_brain: optionalString,
  // Spaces and punctuation stripped, then exactly 11 digits (or blank).
  // Saves the digits only. The check digit is a form warning, not an error.
  abn: withPreprocess(
    (value) => (value === null ? undefined : typeof value === "number" ? String(value) : value),
    z
      .string()
      .transform((s) => normalizeAbn(s))
      .pipe(z.string().refine(isAbnBlankOrElevenDigits, { message: ABN_FORMAT_MESSAGE }))
      .optional()
  ),
  legalbusinessname: optionalString,
  streetaddress: optionalString,
  suburb: optionalString,
  state_dropdown: withPreprocess(blankToUndefined, z.enum(CLIENT_STATES).optional()),
  postcode: withPreprocess(toOptionalPostcode, z.number().int().min(1000).max(9999).optional()),
  payment_days: optionalNumber(
    z.number().int().positive({
      message: "Payment days must be a positive whole number",
    })
  ),
  payment_terms: optionalString,
  keyfirstname: optionalString,
  keylastname: optionalString,
  keyphone: optionalPhone,
  keyemail: optionalEmail,
  billingfirstname: optionalString,
  billinglastname: optionalString,
  billingphone: optionalPhone,
  billingemail: optionalEmail,
  monthlyretainer: nonNegative(),
  organicsocial: nonNegative(),
  /** Last month the media retainer bills ("YYYY-MM", month input). Blank = no end. */
  retainer_end_month: withPreprocess(
    nullToUndefined,
    z
      .string()
      .regex(/^(\d{4}-(0[1-9]|1[0-2]))?$/, "Pick a month, or leave blank for no end.")
      .optional()
  ),
  television_checkbox: optionalBoolean,
  radio_checkbox: optionalBoolean,
  newspapers_checkbox: optionalBoolean,
  magazines_checkbox: optionalBoolean,
  ooh_checkbox: optionalBoolean,
  cinema_checkbox: optionalBoolean,
  digitaldisplay_checkbox: optionalBoolean,
  digitalaudio_checkbox: optionalBoolean,
  digitalvideo_checkbox: optionalBoolean,
  bvod_checkbox: optionalBoolean,
  /** 0112. Admin only; off by default. */
  is_test_client: optionalBoolean,
  // The 8 original fees, form order (CLIENT_FEE_CHANNELS, B22).
  ...percentFeeShape(LEGACY_FEE_FORM_FIELDS),
  // The 12 from 0113 (B22): clearable, admin only, switch channel_client_fees.
  ...clearablePercentFeeShape(CHANNEL_FEE_FORM_FIELDS),
  adservvideo: nonNegative(),
  adservimp: nonNegative(),
  adservdisplay: nonNegative(),
  adservaudio: nonNegative(),
  brand_colour: withPreprocess(
    nullToUndefined,
    z
      .string()
      .regex(/^#?[0-9A-Fa-f]{6}$/, "Brand colour must be a valid 6-digit hex code.")
      .optional()
      .or(z.literal(""))
  ),
})

export type ClientEditFormValues = z.infer<typeof clientEditSchema>

/** Text inputs: a null here would make the input uncontrolled, so these default to "". */
const TEXT_FIELDS = [
  "clientcategory",
  "legalbusinessname",
  "streetaddress",
  "suburb",
  "payment_terms",
  "keyfirstname",
  "keylastname",
  "keyemail",
  "billingfirstname",
  "billinglastname",
  "billingemail",
  ...BRAIN_LINK_FIELDS,
] as const

export function asOptionalString(value: unknown): string {
  if (value == null) return ""
  return String(value)
}

/**
 * Form defaults from a client row (list or by-id API).
 * Legacy id* keys are dropped. Other nulls become "" (text) or undefined.
 */
export function buildEditClientDefaults(
  client: Record<string, unknown> & { id: number }
): ClientEditFormValues {
  const legacy = new Set<string>(LEGACY_PLATFORM_ID_FIELDS)
  const base: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(client)) {
    if (legacy.has(key)) continue
    base[key] = value === null ? undefined : value
  }
  for (const key of TEXT_FIELDS) {
    base[key] = asOptionalString(client[key])
  }
  return {
    ...base,
    id: client.id,
    // Handle both mp_client_name and clientname_input field names
    clientname_input: asOptionalString(client.mp_client_name || client.clientname_input),
    mbaidentifier: asOptionalString(client.mbaidentifier),
    payment_days: (client.payment_days as number | null | undefined) ?? 30,
    brand_colour: (client.brand_colour as string | null | undefined) ?? DEFAULT_CLIENT_BRAND_COLOUR,
    // Show "0" / non-numeric postcodes as empty; the schema drops them anyway
    postcode: ((): number | undefined => {
      const n = toOptionalPostcode(client.postcode)
      return typeof n === "number" ? n : undefined
    })(),
    // ABN may arrive as a number
    abn: client.abn ? String(client.abn) : "",
    // Phone numbers as strings
    keyphone: client.keyphone ? String(client.keyphone) : "",
    billingphone: client.billingphone ? String(client.billingphone) : "",
    // The row stores YYYY-MM-01; the month input wants YYYY-MM.
    retainer_end_month: client.retainer_end_month ? String(client.retainer_end_month).slice(0, 7) : "",
    // Off unless the row says true (rows read before 0112 have no column).
    is_test_client: client.is_test_client === true,
  } as ClientEditFormValues
}

/** Placeholder for a blank Influencers fee: it uses the Content Creator rate. */
export function channelFeeInheritPlaceholder(contentCreatorFee: unknown): string {
  const n = typeof contentCreatorFee === "number" ? contentCreatorFee : Number(contentCreatorFee)
  return contentCreatorFee != null && contentCreatorFee !== "" && Number.isFinite(n)
    ? `Uses Content Creator (${n.toFixed(2)}%)`
    : "Uses Content Creator"
}

/**
 * Drops the 12 fee fields from 0113 unless an admin has the switch
 * channel_client_fees on (B22). Off, the body is what it was before B22.
 */
export function stripChannelFeeFields(
  payload: Record<string, unknown>,
  options: { isAdmin: boolean; channelFees?: boolean }
): void {
  if (options.isAdmin && options.channelFees === true) return
  for (const field of CHANNEL_FEE_FORM_FIELDS) {
    delete payload[field]
  }
}

/** PUT body for `/api/clients/[id]`. Never carries the legacy id* columns. */
export function buildEditClientPayload(
  data: ClientEditFormValues,
  options: {
    isAdmin: boolean
    initialClientBrain: string
    channelFees?: boolean
    now?: () => number
    /** The row's end month when the form opened; a blank then means "clear it". */
    initialRetainerEndMonth?: string | null
  }
): Record<string, unknown> {
  const { clientname_input, ...restData } = data
  const payload: Record<string, unknown> = {
    ...restData,
    mp_client_name: clientname_input,
  }
  for (const field of LEGACY_PLATFORM_ID_FIELDS) {
    delete payload[field]
  }
  // Blank clears the end month (null); untouched blank on a row with none sends nothing.
  if (payload.retainer_end_month === "") {
    if (options.initialRetainerEndMonth) payload.retainer_end_month = null
    else delete payload.retainer_end_month
  }
  stripChannelFeeFields(payload, options)
  // UI-gate only: non-admins must never write brain/link or admin-only fields
  // (even if defaults rode along). The PUT route is admin only as well.
  if (!options.isAdmin) {
    for (const field of BRAIN_LINK_FIELDS) {
      delete payload[field]
    }
    for (const field of ADMIN_ONLY_FIELDS) {
      delete payload[field]
    }
  } else {
    const nextBrain = data.client_brain ?? ""
    if (nextBrain !== options.initialClientBrain) {
      payload.client_brain_updated_at = (options.now ?? Date.now)()
    }
  }
  return payload
}

export const EDIT_CLIENT_FIELD_LABELS: Record<string, string> = {
  id: "Client id",
  clientname_input: "Client Name",
  mbaidentifier: "MBA Identifier",
  clientcategory: "Client Category",
  website: "Website",
  facebook_url: "Facebook",
  instagram_url: "Instagram",
  linkedin_url: "LinkedIn",
  tiktok_url: "TikTok",
  client_brain: "Client marketing brain",
  abn: "ABN",
  legalbusinessname: "Legal Business Name",
  streetaddress: "Street Address",
  suburb: "Suburb",
  state_dropdown: "State",
  postcode: "Postcode",
  payment_days: "Payment Days",
  payment_terms: "Payment Terms",
  keyfirstname: "Key contact first name",
  keylastname: "Key contact last name",
  keyphone: "Key contact phone",
  keyemail: "Key contact email",
  billingfirstname: "Billing first name",
  billinglastname: "Billing last name",
  billingphone: "Billing phone",
  billingemail: "Billing email",
  monthlyretainer: "Media retainer (a month, ex GST)",
  retainer_end_month: "Media retainer last month",
  organicsocial: "Organic Social",
  ...Object.fromEntries(
    [...clientFeeFormRows("legacy"), ...clientFeeFormRows("0113")].map((row) => [row.field, `Fee: ${row.label}`])
  ),
  adservvideo: "Ad serving: Video",
  adservimp: "Ad serving: Impression",
  adservdisplay: "Ad serving: Display",
  adservaudio: "Ad serving: Audio",
  television_checkbox: "Television",
  radio_checkbox: "Radio",
  newspapers_checkbox: "Newspapers",
  magazines_checkbox: "Magazines",
  ooh_checkbox: "OOH",
  cinema_checkbox: "Cinema",
  digitaldisplay_checkbox: "Digital Display",
  digitalaudio_checkbox: "Digital Audio",
  digitalvideo_checkbox: "Digital Video",
  bvod_checkbox: "BVOD",
  is_test_client: "Test or internal client",
  brand_colour: "Brand Colour",
}
