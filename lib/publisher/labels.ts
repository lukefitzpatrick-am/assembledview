import type { Publisher } from "@/lib/types/publisher"
import { MEDIA_TYPE_SLUG_TO_DASHBOARD_LABEL } from "@/lib/publisher/scheduleLabels"

/** Media type flags in the order the Publishers list shows them (`pub_<slug>`). */
export const PUBLISHER_MEDIA_TYPES = [
  "television",
  "radio",
  "newspaper",
  "magazines",
  "ooh",
  "cinema",
  "digidisplay",
  "digiaudio",
  "digivideo",
  "bvod",
  "integration",
  "search",
  "socialmedia",
  "progdisplay",
  "progvideo",
  "progbvod",
  "progaudio",
  "progooh",
  "influencers",
] as const

export function publisherTypeLabel(type: Publisher["publishertype"] | null | undefined): string {
  return type === "internal_biddable" ? "Internal biddable" : "Direct"
}

/** Who sends the client the invoice for this publisher's media. */
export function billedByLabel(agency: Publisher["billingagency"] | null | undefined): string {
  return agency === "advertising associates" ? "Billed by AA" : "Billed by Assembled Media"
}

export function isBilledByAa(publisher: Pick<Publisher, "billingagency">): boolean {
  return publisher.billingagency === "advertising associates"
}

export function publisherMediaTypeLabels(publisher: Publisher): string[] {
  return PUBLISHER_MEDIA_TYPES.filter((type) => publisher[`pub_${type}` as keyof Publisher]).map(
    (type) => MEDIA_TYPE_SLUG_TO_DASHBOARD_LABEL[type] ?? type,
  )
}
