/** CC4: the three contract documents. Pure and small, so the browser can import it without the filler (jszip). */
export type ContractDocument = "agreement" | "terms" | "appointment"
export const CONTRACT_DOCUMENTS: readonly ContractDocument[] = ["agreement", "terms", "appointment"]
export const DOCUMENT_TITLE: Record<ContractDocument, string> = {
  agreement: "Media Services Agreement",
  terms: "Terms and Conditions",
  appointment: "Letter of Appointment",
}
