/**
 * Missing required publisher fields as messages on their fields (Q858-869).
 * Anything else goes to `apiErrorResponse` with `PUBLISHER_FIELD_LABELS`.
 */
import { PUBLISHER_FIELD_LABELS } from "@/lib/validations/publisher"

export function publisherMissingFields(error: unknown): { error: string; code: string; fieldErrors: Record<string, string> } | null {
  const message = error instanceof Error ? error.message : ""
  if (!message.startsWith("Missing required fields")) return null
  const fields = message.replace(/^Missing required fields:\s*/, "").split(",").map((f) => f.trim()).filter(Boolean)
  const labels = fields.map((field) => PUBLISHER_FIELD_LABELS[field] ?? field)
  return {
    error: `Fill in ${labels.join(" and ")}, then save again. Nothing was saved.`,
    code: "required",
    fieldErrors: Object.fromEntries(fields.map((field) => [field, "This is required."])),
  }
}
