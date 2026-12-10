/**
 * m365_folder_templates (0148): the folders AV makes in a new campaign's
 * channel folder. Each save adds a row (history kept); the newest row is used.
 * Null before 0148.
 */
import "server-only"

import { desc, eq } from "drizzle-orm"

import { getDb } from "@/db"
import { m365FolderTemplates } from "@/db/schema"
import { isMarkerApplied } from "@/lib/db/markers"

export const FOLDER_TEMPLATES_MARKER = "0148_m365_folder_templates"

export type FolderTemplate = { folders: string[]; savedBy: string; savedAt: string }

export async function latestCampaignTemplate(): Promise<FolderTemplate | null> {
  if (!(await isMarkerApplied(FOLDER_TEMPLATES_MARKER))) return null
  const [row] = await getDb()
    .select()
    .from(m365FolderTemplates)
    .where(eq(m365FolderTemplates.kind, "campaign"))
    .orderBy(desc(m365FolderTemplates.id))
    .limit(1)
  return row ? { folders: row.folders, savedBy: row.createdByEmail, savedAt: row.createdAt } : null
}

export async function saveCampaignTemplate(folders: string[], actorEmail: string): Promise<boolean> {
  if (!(await isMarkerApplied(FOLDER_TEMPLATES_MARKER))) return false
  await getDb().insert(m365FolderTemplates).values({ kind: "campaign", folders, createdByEmail: actorEmail })
  return true
}
