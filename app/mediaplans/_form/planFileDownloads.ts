import {
  NotApprovedError,
  NotSavedError,
  downloadStoredPlanFile,
  type StoredPlanFileKind,
} from "@/lib/docs/downloadStoredPlanFile"

/**
 * The plan files both plan pages download (S3 batch 5): the stored media plan
 * and AA workbook, with the draft as the fallback. Each page decides which
 * version counts as published and passes its own draft and busy handlers.
 */

export type PlanToast = (t: { title: string; description?: string; variant?: "destructive" }) => void
/** The browser save (file-saver `saveAs` on the pages). */
export type PlanSave = (blob: Blob, fileName: string) => void

const notReady = (toast: PlanToast) =>
  toast({ title: "File not ready", description: "Regenerate documents from the plan list." })

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Failed to download media plan"

/**
 * Publish turn: the stored media plan for the version this save just wrote
 * (the published id and dirty flag have not re-rendered yet). A file still
 * being written gets one retry after 2 seconds.
 */
export async function downloadPublishedMediaPlan(args: {
  versionId: number | undefined
  quiet: boolean
  toast: PlanToast
  save: PlanSave
  setBusy: (busy: boolean) => void
  wait?: (ms: number) => Promise<void>
}): Promise<boolean> {
  const { versionId, quiet, toast, setBusy } = args
  const wait = args.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  if (typeof versionId !== "number" || !(versionId > 0)) {
    notReady(toast)
    return false
  }
  setBusy(true)
  const fetchStored = async () => {
    try {
      return await downloadStoredPlanFile({ versionId, kind: "media_plan" })
    } catch (error) {
      if (!(error instanceof NotSavedError)) throw error
      await wait(2000)
      return downloadStoredPlanFile({ versionId, kind: "media_plan" })
    }
  }
  try {
    const { blob, fileName } = await fetchStored()
    args.save(blob, fileName)
    return true
  } catch (error: unknown) {
    if (error instanceof NotSavedError) {
      notReady(toast)
      return false
    }
    console.error(error)
    if (!quiet) toast({ title: "Error", description: errorText(error), variant: "destructive" })
    return false
  } finally {
    setBusy(false)
  }
}

/**
 * The published version's stored file, or the draft when there is no
 * published version or it is not approved. A missing stored file runs
 * `notSaved` when the page has one, else says the file is not ready.
 */
export async function downloadStoredOrDraftPlanFile(args: {
  kind: StoredPlanFileKind
  /** The version whose stored file to serve; null serves the draft. */
  publishedVersionId: number | null
  draft: () => Promise<boolean>
  notSaved?: (versionId: number) => Promise<boolean>
  successDescription: string
  quiet: boolean
  toast: PlanToast
  save: PlanSave
  setBusy: (busy: boolean) => void
}): Promise<boolean> {
  const { kind, publishedVersionId, draft, notSaved, quiet, toast, setBusy } = args
  if (publishedVersionId == null) return draft()
  setBusy(true)
  try {
    const { blob, fileName } = await downloadStoredPlanFile({ versionId: publishedVersionId, kind })
    args.save(blob, fileName)
    if (!quiet) toast({ title: "Success", description: args.successDescription })
    return true
  } catch (error: unknown) {
    if (error instanceof NotApprovedError) return await draft()
    if (error instanceof NotSavedError) {
      if (notSaved) return await notSaved(publishedVersionId)
      notReady(toast)
      return false
    }
    console.error(error)
    if (!quiet) toast({ title: "Error", description: errorText(error), variant: "destructive" })
    return false
  } finally {
    setBusy(false)
  }
}

/** The naming conventions workbook, from the page's own generator. */
export async function downloadNamingConventions(args: {
  generate: () => Promise<{ blob: Blob; fileName: string; tokenPath: string }>
  toast: PlanToast
  save: PlanSave
  setBusy: (busy: boolean) => void
}): Promise<void> {
  const { toast, setBusy } = args
  setBusy(true)
  try {
    const { blob, fileName, tokenPath } = await args.generate()
    args.save(blob, fileName)
    toast({
      title: "Success",
      description:
        tokenPath === "ai"
          ? "Naming conventions downloaded (AI-cleaned tokens)"
          : "Naming conventions downloaded (auto slugs)",
    })
  } catch (error: unknown) {
    console.error("Naming download error:", error)
    toast({
      title: "Error",
      description: (error instanceof Error && error.message) || "Failed to download naming conventions",
      variant: "destructive",
    })
  } finally {
    setBusy(false)
  }
}
