import type AvaTool from "./types"
import { toChatFileAttachment } from "@/lib/ava/chatFileAttachment"
import {
  asNumber,
  asRecord,
  asString,
  jsonContent,
  resolveMediaContainerScope,
  resolveScopedMba,
} from "./helpers"

/** Explicit caveat: chat cannot see unsaved create/edit form state. */
export const NAMING_WORKBOOK_SAVED_PLAN_CAVEAT =
  "Uses the SAVED plan in Xano only — unsaved create/edit form edits are not visible to chat. For in-progress work, use Generate Naming (Ava) on the plan page (source of truth for live form state)."

const XLSX_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

export { globalsFromSavedNamingPlan } from "@/lib/naming/savedNamingWorkbook"

export const generateNamingWorkbookTool: AvaTool = {
  definition: {
    name: "generate_naming_workbook",
    description:
      "Export a naming-conventions XLSX workbook for a saved MBA (channel tabs + Input sheet + AVA-shortened targeting/geo tokens). " +
      NAMING_WORKBOOK_SAVED_PLAN_CAVEAT +
      " The chat UI shows a download card — confirm briefly (e.g. Naming workbook ready) and note AI vs slug tokens; do not paste a download URL.",
    input_schema: {
      type: "object",
      properties: {
        mba: {
          type: "string",
          description: "MBA number to export.",
        },
        mbaNumber: {
          type: "string",
          description: "Alias for mba.",
        },
        versionNumber: {
          type: "number",
          description:
            "Plan version to scope. Defaults to page context version when present; omit for MBA-wide containers.",
        },
        useAva: {
          type: "boolean",
          description:
            "When true (default), run the AVA token summariser. On AVA failure the workbook still exports with auto slugs.",
        },
      },
      required: [],
      additionalProperties: false,
    },
  },
  async execute(input, context) {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return {
        content:
          "Naming workbook export is unavailable: BLOB_READ_WRITE_TOKEN is not configured.",
        isError: true,
      }
    }

    const args = asRecord(input)
    const scopedMba = resolveScopedMba(
      context,
      asString(args.mba) ?? asString(args.mbaNumber),
    )
    if (!scopedMba.ok) return { content: scopedMba.error, isError: true }
    if (!scopedMba.mba) {
      return {
        content: "mba is required to generate a naming workbook.",
        isError: true,
      }
    }

    try {
      const { buildSavedNamingWorkbook } = await import("@/lib/naming/savedNamingWorkbook")
      const { storeNamingWorkbookBuffer } = await import(
        "@/lib/naming/storeNamingExport"
      )

      const { mediaTypeFilter } = resolveMediaContainerScope(context)
      const versionNumber =
        asNumber(args.versionNumber) ?? context.versionNumber ?? undefined
      const built = await buildSavedNamingWorkbook({
        mba: scopedMba.mba,
        versionNumber,
        mediaTypeFilter,
        pageContext: context.pageContext,
        useAva: args.useAva !== false,
      })
      if (!built) {
        return {
          content: jsonContent({
            error: "no_naming_channels",
            message:
              "No saved naming-relevant line items found for this MBA/version (digital/prog/search/social). Save the plan first, or use Generate Naming (Ava) on the plan page for unsaved edits.",
            caveat: NAMING_WORKBOOK_SAVED_PLAN_CAVEAT,
          }),
          isError: true,
        }
      }
      const { buffer, filename, tokenPath, appliedCount, version } = built
      const exportResult = await storeNamingWorkbookBuffer(
        scopedMba.mba,
        filename,
        buffer as ArrayBuffer,
      )
      const sizeBytes =
        buffer instanceof ArrayBuffer
          ? buffer.byteLength
          : Buffer.byteLength(buffer as Buffer)

      const attachment = toChatFileAttachment({
        fileName: exportResult.filename,
        url: `/api/naming/exports/download?path=${encodeURIComponent(exportResult.pathname)}`,
        contentType: XLSX_CONTENT_TYPE,
        sizeBytes,
      })

      return {
        content: jsonContent({
          filename: exportResult.filename,
          tokenPath,
          appliedCount,
          version,
          caveat: NAMING_WORKBOOK_SAVED_PLAN_CAVEAT,
          note:
            "A download card is shown in the chat UI — reply briefly (e.g. Naming workbook ready); do not paste a download URL. " +
            (tokenPath === "ai"
              ? `AI-cleaned ${appliedCount} targeting/geo token(s).`
              : "Used auto slugs (AI skipped or unavailable)."),
        }),
        attachments: [attachment],
        isError: false,
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        content: `Failed to generate naming workbook: ${message}`,
        isError: true,
      }
    }
  },
}
