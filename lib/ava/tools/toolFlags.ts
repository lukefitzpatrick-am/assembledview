/**
 * Live switch values for Ava's gated tools (billing revisions, true-up, query_data, SharePoint, phase 1 helpers),
 * read once per chat turn from lib/features/server.
 */
import "server-only"

import { isBillingRevisionsEnabled } from "@/lib/finance/revisions/flag"
import { isFeatureOn } from "@/lib/features/server"

import type { AvaToolFlags } from "./pageToolOffer"

export async function readAvaToolFlags(): Promise<AvaToolFlags> {
  const [billingRevisions, trueUp, dataQuery, sharepoint, helpers, taskProposals, mailDrafts, planDrafts, planEdits] = await Promise.all([
    isBillingRevisionsEnabled(),
    isFeatureOn("true_up"),
    isFeatureOn("ava_data_query"),
    isFeatureOn("ava_sharepoint"),
    isFeatureOn("ava_helpers"),
    isFeatureOn("ava_task_proposals"),
    isFeatureOn("ava_mail_drafts"),
    isFeatureOn("ava_plan_drafts"),
    isFeatureOn("ava_plan_edits"),
  ])
  return { billingRevisions, trueUp, dataQuery, sharepoint, helpers, taskProposals, mailDrafts, planDrafts, planEdits }
}
