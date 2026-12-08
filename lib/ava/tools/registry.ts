import type Anthropic from "@anthropic-ai/sdk";
import type { PageContext } from "@/lib/ava/types";
import type AvaTool from "./types";
import { AVA_TOOL_NAMES } from "./summaries";
import {
  avaToolDefinitionsForPage as filterToolsForPage,
  type AvaToolFlags,
  type AvaToolOfferScope,
} from "./pageToolOffer";
import { applyFormPatchTool } from "./applyFormPatch";
import { applyParsedPlanTool } from "./applyParsedPlan";
import { getPendingIngestReviewTool } from "./getPendingIngestReview";
import { acceptIngestProposalTool } from "./acceptIngestProposal";
import { loadIngestIntoFormTool } from "./loadIngestIntoForm";
import { adjustLineItemsTool } from "./adjustLineItems";
import { calculateMediaMathTool } from "./calculateMediaMath";
import { getMediaPlanSummaryTool } from "./getMediaPlanSummary";
import { getClientDetailsTool } from "./getClientDetails";
import { getCampaignContextTool } from "./getCampaignContext";
import { getSavedAudiencesTool } from "./getSavedAudiences";
import { getBestPracticeTool } from "./getBestPractice";
import { getNamingRulesTool } from "./getNamingRules";
import { getCreativeAssetsTool } from "./getCreativeAssets";
import { getBrandAssetsTool } from "./getBrandAssets";
import { getMethodologyTool } from "./getMethodology";
import { getPacingSnapshotTool } from "./getPacingSnapshot";
import { getDeliverySnapshotTool } from "./getDeliverySnapshot";
import { getPlatformSpecsTool } from "./getPlatformSpecs";
import { startMiInterviewTool } from "./startMiInterview";
import { generateMiWorkbookTool } from "./generateMiWorkbook";
import { generateNamingWorkbookTool } from "./generateNamingWorkbook";
import { loadSkillTool } from "./loadSkill";
import { generatePerformanceReportTool } from "./generatePerformanceReport";
import { getClientBrainTool } from "./getClientBrain";
import { saveClientBrainTool } from "./saveClientBrain";
import {
  getCampaignInsightsTool,
  getClientInsightsTool,
} from "./getCampaignInsights";
import { queryCampaignLinesTool } from "./queryCampaignLines";
import { queryScheduleMonthsTool } from "./queryScheduleMonths";
import { searchLineItemsTool } from "./searchLineItems";
import { queryFinanceSummaryTool } from "./queryFinanceSummary";
import { queryXeroStatusTool } from "./queryXeroStatus";
import { runScenarioTool } from "./runScenario";
import { previewBillingRevisionTool } from "./previewBillingRevision";
import { queryTrueUpTool } from "./queryTrueUp";
import { getPacingAttentionTool } from "./getPacingAttention";
import { getMyDataQualityItemsTool } from "./getMyDataQualityItems";
import { getMonthEndStatusTool } from "./getMonthEndStatus";
import { getMyPrioritiesTool } from "./getMyPriorities";
import { proposeCodexTaskTool } from "./proposeCodexTask";
import { proposeMailDraftTool } from "./proposeMailDraft";
import { draftPlanOutlineTool } from "./draftPlanOutline";
import { proposePlanEditsTool } from "./proposePlanEdits";
import { getMySuggestionsTool } from "./getMySuggestions";
import { queryDataTool } from "./queryData";
import { searchClientFilesTool } from "./searchClientFiles";
import { getClientCodexContextTool } from "./getClientCodexContext";

const AVA_TOOLS: AvaTool[] = [
  getMediaPlanSummaryTool,
  applyFormPatchTool,
  applyParsedPlanTool,
  getPendingIngestReviewTool,
  acceptIngestProposalTool,
  loadIngestIntoFormTool,
  adjustLineItemsTool,
  calculateMediaMathTool,
  getClientDetailsTool,
  getCampaignContextTool,
  getSavedAudiencesTool,
  getBestPracticeTool,
  getNamingRulesTool,
  getCreativeAssetsTool,
  getBrandAssetsTool,
  getMethodologyTool,
  getPacingSnapshotTool,
  getDeliverySnapshotTool,
  getPlatformSpecsTool,
  startMiInterviewTool,
  generateMiWorkbookTool,
  generateNamingWorkbookTool,
  loadSkillTool,
  generatePerformanceReportTool,
  getClientBrainTool,
  saveClientBrainTool,
  getClientInsightsTool,
  getCampaignInsightsTool,
  queryCampaignLinesTool,
  queryScheduleMonthsTool,
  searchLineItemsTool,
  queryFinanceSummaryTool,
  queryXeroStatusTool,
  runScenarioTool,
  previewBillingRevisionTool,
  queryTrueUpTool,
  queryDataTool,
  searchClientFilesTool,
  getClientCodexContextTool,
  getPacingAttentionTool,
  getMyDataQualityItemsTool,
  getMonthEndStatusTool,
  getMyPrioritiesTool,
  proposeCodexTaskTool,
  proposeMailDraftTool,
  draftPlanOutlineTool,
  proposePlanEditsTool,
  getMySuggestionsTool,
];

const registeredNames = AVA_TOOLS.map((t) => t.definition.name);
if (
  registeredNames.length !== AVA_TOOL_NAMES.length ||
  registeredNames.some((name, i) => name !== AVA_TOOL_NAMES[i])
) {
  throw new Error(
    `AVA tool registry out of sync with AVA_TOOL_NAMES.\nregistered=${registeredNames.join(",")}\ncatalog=${AVA_TOOL_NAMES.join(",")}`,
  );
}

export const AVA_TOOL_DEFINITIONS: Anthropic.Tool[] = AVA_TOOLS.map(
  (t) => t.definition,
);

export function avaToolDefinitionsForPage(
  pageContext?: PageContext,
  flags?: AvaToolFlags,
  scope?: AvaToolOfferScope,
): Anthropic.Tool[] {
  return filterToolsForPage(AVA_TOOL_DEFINITIONS, pageContext, flags, scope);
}

const toolsByName = new Map<string, AvaTool>(
  AVA_TOOLS.map((t) => [t.definition.name, t]),
);

export function getToolByName(name: string): AvaTool | undefined {
  return toolsByName.get(name);
}

/** Exported for registry integrity tests. */
export function listAvaTools(): AvaTool[] {
  return [...AVA_TOOLS];
}
