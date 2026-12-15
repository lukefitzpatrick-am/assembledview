/**
 * Live switch values for Ava's gated tools (query_data and SharePoint; the rest are always on),
 * read once per chat turn from lib/features/server.
 */
import "server-only"

import { isFeatureOn } from "@/lib/features/server"
import { hasSigningKey } from "@/lib/security/signingSecret"

import type { AvaToolFlags } from "./pageToolOffer"

export async function readAvaToolFlags(): Promise<AvaToolFlags> {
  const [dataQuery, sharepoint] = await Promise.all([isFeatureOn("ava_data_query"), isFeatureOn("ava_sharepoint")])
  const codexMemory = true
  // The AVA helper, proposal, draft, edit, inbox and taint switches are retired (always on).
  return { billingRevisions: true, trueUp: true, dataQuery, sharepoint, helpers: true, taskProposals: true, mailDrafts: true, planDrafts: true, planEdits: true, inboxScan: true, taintRecord: hasSigningKey("ava-taint"), codexMemory }
}
