/**
 * The client save refusals the write layer raises on purpose
 * (`lib/data/writeClients.ts`), as plain words on the field (Q858-869).
 * Anything else goes to `apiErrorResponse` with these labels.
 */
import { INVALID_MBA_IDENTIFIER, INVALID_RETAINER_END_MONTH } from "@/lib/data/writeClients"

import { EDIT_CLIENT_FIELD_LABELS } from "./editClientFormSchema"

/** The database column to its form field, where they differ. */
export const CLIENT_FIELD_NAMES: Readonly<Record<string, string>> = { mp_client_name: "clientname_input" }
export const CLIENT_FIELD_LABELS = EDIT_CLIENT_FIELD_LABELS

export type ClientSaveRefusal = { error: string; code: string; fieldErrors: Record<string, string> }

export function clientSaveRefusal(error: unknown): ClientSaveRefusal | null {
  const message = error instanceof Error ? error.message : ""
  if (message.startsWith("Missing required fields:")) {
    const fields = message
      .replace(/^Missing required fields:\s*/, "")
      .split(",")
      .map((name) => CLIENT_FIELD_NAMES[name.trim()] ?? name.trim())
      .filter(Boolean)
    const labels = fields.map((field) => CLIENT_FIELD_LABELS[field] ?? field)
    return {
      error: `Fill in ${labels.join(" and ")}, then save again. Nothing was saved.`,
      code: "required",
      fieldErrors: Object.fromEntries(fields.map((field) => [field, "This is required."])),
    }
  }
  if (message.startsWith(INVALID_MBA_IDENTIFIER)) {
    const problem = message.slice(INVALID_MBA_IDENTIFIER.length).replace(/^:\s*/, "").trim()
    const why = problem || "This client code isn't allowed."
    return {
      error: `${CLIENT_FIELD_LABELS.mbaidentifier}: ${why} Nothing was saved.`,
      code: "invalid_client_code",
      fieldErrors: { mbaidentifier: why },
    }
  }
  if (message.startsWith(INVALID_RETAINER_END_MONTH)) {
    const why = "Pick a month, or leave blank for no end."
    return {
      error: `${CLIENT_FIELD_LABELS.retainer_end_month}: ${why} Nothing was saved.`,
      code: "invalid_month",
      fieldErrors: { retainer_end_month: why },
    }
  }
  return null
}
