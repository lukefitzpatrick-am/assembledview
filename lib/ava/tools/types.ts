/* AVA tool contract. Claude tool-era. */

import type Anthropic from "@anthropic-ai/sdk";
import type {
  ChatFileAttachment,
  ChatInterviewQuestion,
  FormPatch,
  PageContext,
} from "@/lib/ava/types";
import type {
  AutopopulateChannel,
  CapturedLineItemsLoad,
  MapperResult,
} from "@/lib/ava/autopopulate/types";
import type { UserRole } from "@/lib/rbac";
import type { IngestChatSummary } from "@/lib/mediaplans/ingest/summariseIngestReview";

export type PendingParsedPlan = {
  channel: AutopopulateChannel;
  mapped: MapperResult;
  fileName?: string;
};

export type PendingIngest = {
  stageId: string;
  fileName?: string;
  /** Same shape as summariseIngestReview — structured turn context, never user-turn prose. */
  summary?: IngestChatSummary;
};

export type AvaToolContext = {
  pageContext: PageContext | undefined;
  clientSlug: string | undefined;
  mbaNumber: string | undefined;
  /** Active plan version from page context (edit page `?version=`). */
  versionNumber: number | undefined;
  /** Enabled media-container keys from page context switches. */
  enabledMediaTypes: string[] | undefined;
  userSub: string | undefined;
  userEmail: string | undefined;
  /** Caller roles from chat-v2 session (defence-in-depth scoping inside tools). */
  roles: UserRole[];
  /** Tenant client slugs from session claims (empty for admin / unscoped). */
  clientSlugs: string[];
  /** Optional MBA allow-list from session app_metadata. */
  mbaNumbers: string[];
  capturedPatch: FormPatch | null;
  /**
   * Display-only file cards collected during this turn (same side-channel pattern as
   * `capturedPatch`). Never fed back into Anthropic message history.
   */
  capturedAttachments: ChatFileAttachment[] | null;
  /**
   * Display-only MI interview question cards for this turn (same side-channel pattern).
   * Never fed back into Anthropic message history.
   */
  capturedQuestions: ChatInterviewQuestion[] | null;
  /** Pending Stage-2 mapper result from AVA xlsx attach (client-supplied, same turn). */
  pendingParsedPlan: PendingParsedPlan | null;
  /** Staged Hub ingest review from AVA xlsx attach (stage store id — not a re-upload). */
  pendingIngest?: PendingIngest | null;
  /** Set when get_pending_ingest_review finds a missing or expired stage. */
  ingestStageMissing?: boolean;
  /** Side-channel: bulk line-items load for bridge setLineItems. */
  capturedLineItemsLoad: CapturedLineItemsLoad | null;
  /**
   * Current create/edit grid line items from bridge getLineItems (client-supplied).
   * Used by adjust_line_items — never trust model-fabricated rows.
   */
  currentLineItems: {
    radio?: Record<string, unknown>[];
    ooh?: Record<string, unknown>[];
  } | null;
  /** The person's latest message this turn (the "ask" an action records). */
  lastUserMessage?: string | null;
  /** Side-channel: one AVA action proposal for the chat card (never model-facing). */
  capturedActionProposal?: AvaActionProposal | null;
  /** Side-channel: R7 plan outline for the chat card (create page; never model-facing). */
  capturedPlanOutline?: AvaPlanOutline | null;
  /** Q85: the plan's digital lines as the page sent them (bridge getPlanLines; never trusted beyond their shape). */
  planLines?: import("../lineItems/planEditOps").PlanEditLine[] | null;
  /** Q778: the plan's campaign dates as the page sent them (local YYYY-MM-DD). */
  planCampaign?: import("../lineItems/planEditOps").PlanCampaignDates | null;
  /** Side-channel: Q85 edit card; the person's Apply press changes the form (never model-facing). */
  capturedPlanEdits?: AvaPlanEdits | null;
  /** Preview tokens the widget sent back from the previous turn (previewToken.ts); an apply needs one. */
  previewTokens?: Partial<Record<import("./previewToken").AvaPreviewKind, string>>;
  /** Side-channel: preview tokens issued this run, for the next request (never model-facing). */
  capturedPreviewTokens?: Partial<Record<import("./previewToken").AvaPreviewKind, string>>;
};

/** R7: the outline card. The person's Fill form press sets the create form; nothing is saved. */
export type AvaPlanOutline = import("../planOutline").PlanOutline & { clientId: number };

/** Q85: the edit card. Apply refuses after 30 minutes or when a channel's lines changed (fingerprints). */
export type AvaPlanEdits = {
  createdAt: number;
  fingerprints: Record<string, string>;
  changes: import("../lineItems/planEditOps").PlanEditResult["changes"];
  refusals: string[];
  /** Q778: the campaign dates Apply sets, and the dates the card was drawn for. */
  campaign: import("../lineItems/planEditOps").PlanEditResult["campaign"];
};

/** An AVA proposal the person confirms in the chat card (R4). The token is signed by the app. */
export type AvaActionProposal =
  | {
      action: "codex_task_create";
      summary: { title: string; clientName: string; mbaNumber: string | null; dueOn: string | null; assigneeEmail: string };
      token: string;
    }
  | {
      /** R8: an Outlook draft; the person sends it from Outlook. */
      action: "m365_mail_draft";
      summary: { to: string[]; cc: string[]; subject: string; preview: string };
      token: string;
    }
  | {
      /** Q82: a client brain; the card shows the full text, even in a chat a brain read locked. */
      action: "client_brain_save";
      summary: { clientName: string; brain: string; links: Record<string, string>; replaces?: string[] };
      token: string;
    };

export type AvaToolResult = {
  content: string;
  isError?: boolean;
  /** Optional file cards for the chat UI; stripped from model-facing content. */
  attachments?: ChatFileAttachment[];
  /** Optional interview question cards for the chat UI; stripped from model-facing content. */
  questions?: ChatInterviewQuestion[];
  /** Stage id was present but ingestStageStore has no package (not expiry). */
  ingestStageMissing?: boolean;
  /** Money-gate refuse — same `block_reason` the Hub 409 body returns. */
  block_reason?: string | null;
  /** Money-gate refuse — same `reconciliation.delta` the Hub 409 body returns. */
  delta?: number | null;
};

export default interface AvaTool {
  definition: Anthropic.Tool;
  execute: (input: unknown, context: AvaToolContext) => Promise<AvaToolResult>;
}
