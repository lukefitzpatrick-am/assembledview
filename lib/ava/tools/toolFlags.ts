/**
 * Live switch values for Ava's gated tools (billing revisions, true-up, query_data, SharePoint, phase 1 helpers, Codex memory),
 * read once per chat turn from lib/features/server.
 */
import "server-only"

import { isFeatureOn } from "@/lib/features/server"
import { hasSigningKey } from "@/lib/security/signingSecret"

import type { AvaToolFlags } from "./pageToolOffer"

export async function readAvaToolFlags(): Promise<AvaToolFlags> {
  const [dataQuery, sharepoint, helpers, taskProposals, mailDrafts, planDrafts, planEdits, inboxScan, taintRecordOn, codexMemory] = await Promise.all([
    isFeatureOn("ava_data_query"),
    isFeatureOn("ava_sharepoint"),
    isFeatureOn("ava_helpers"),
    isFeatureOn("ava_task_proposals"),
    isFeatureOn("ava_mail_drafts"),
    isFeatureOn("ava_plan_drafts"),
    isFeatureOn("ava_plan_edits"),
    isFeatureOn("ava_inbox_scan"),
    isFeatureOn("ava_taint_record"),
    isFeatureOn("codex_ava_memory"),
  ])
  return { billingRevisions: true, trueUp: true, dataQuery, sharepoint, helpers, taskProposals, mailDrafts, planDrafts, planEdits, inboxScan, taintRecord: taintRecordOn && hasSigningKey("ava-taint"), codexMemory }
}
