/**
 * m365_folder_templates (0148): the folders AV makes in a new campaign's
 * channel folder, and (0167) the folders a client's General channel should
 * hold. Each save adds a row (history kept); the newest row per kind is used.
 * Null before the migration that adds the kind.
 */
import "server-only"

import { desc, eq } from "drizzle-orm"

import { getDb } from "@/db"
import { m365FolderTemplates } from "@/db/schema"
import { isMarkerApplied } from "@/lib/db/markers"

export const FOLDER_TEMPLATES_MARKER = "0148_m365_folder_templates"
/** 0167 adds the client_general kind (and the zz Previous Campaigns tables). */
export const PREVIOUS_CAMPAIGNS_MARKER = "0167_m365_previous_campaigns"

export type TemplateKind = "campaign" | "client_general"
export type FolderTemplate = { folders: string[]; savedBy: string; savedAt: string }

const MARKER: Record<TemplateKind, string> = { campaign: FOLDER_TEMPLATES_MARKER, client_general: PREVIOUS_CAMPAIGNS_MARKER }

export async function latestTemplate(kind: TemplateKind): Promise<FolderTemplate | null> {
  if (!(await isMarkerApplied(MARKER[kind]))) return null
  const [row] = await getDb()
    .select()
    .from(m365FolderTemplates)
    .where(eq(m365FolderTemplates.kind, kind))
    .orderBy(desc(m365FolderTemplates.id))
    .limit(1)
  return row ? { folders: row.folders, savedBy: row.createdByEmail, savedAt: row.createdAt } : null
}

export async function saveTemplate(kind: TemplateKind, folders: string[], actorEmail: string): Promise<boolean> {
  if (!(await isMarkerApplied(MARKER[kind]))) return false
  await getDb().insert(m365FolderTemplates).values({ kind, folders, createdByEmail: actorEmail })
  return true
}

export const latestCampaignTemplate = () => latestTemplate("campaign")
export const saveCampaignTemplate = (folders: string[], actorEmail: string) => saveTemplate("campaign", folders, actorEmail)
