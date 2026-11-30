import { SAVE_PUBLISHES_IMMEDIATELY, showExplicitPublishButton } from "@/lib/mediaplan/resolvePostgresSaveMode"

/**
 * The save bar's routes into `handleSaveAll`, the same on both plan pages
 * (S3 A2.5). Spread onto `PlanWizardBottomBar`; every route is one save.
 */

export type PlanSaveAllOpts = {
  intent?: "save" | "publish"
  exitAfter?: boolean
  download?: boolean
  zipAfter?: boolean
  ackAaWarnings?: boolean
}

export function planSaveBarRoutes(saveAll: (opts?: PlanSaveAllOpts) => Promise<unknown>, isPublished: boolean) {
  const publishAndDownload = () => void saveAll({ intent: "publish", download: true })
  const publishAndExit = () => void saveAll({ intent: "publish", exitAfter: true })
  return {
    savePublishesImmediately: SAVE_PUBLISHES_IMMEDIATELY,
    onPrimary: SAVE_PUBLISHES_IMMEDIATELY ? publishAndDownload : () => void saveAll(),
    onPublishAndExit: publishAndExit,
    onSaveAndExit: () => void saveAll({ exitAfter: true }),
    showExplicitPublish: showExplicitPublishButton(isPublished),
    onExplicitPublish: publishAndDownload,
    onExplicitPublishAndExit: publishAndExit,
  }
}
