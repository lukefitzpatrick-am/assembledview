import type { PageContext } from "@/lib/ava/types"
import { featureEnvValue } from "@/lib/features/registry"
import {
  CAMPAIGN_READ_GENERATE_SURFACE,
  CAMPAIGN_READ_GENERATE_TOOLS,
} from "@/lib/campaign-read/generateTools"
import { isTasksPath } from "@/lib/ava/conversationScope"
import { hasSigningKey } from "@/lib/security/signingSecret"

import {
  TASKS_TOOL_ALLOWLIST,
  avaToolTag,
  isCaptureTool,
  isReadTool,
  type AvaToolTagLookup, isProposalOnlyTool } from "./toolAccess"

const MEDIA_PLAN_CREATE = /^\/mediaplans\/create\/?$/
const MEDIA_PLAN_EDIT = /^\/mediaplans\/mba\/[^/]+\/edit\/?$/
const MBA_DETAIL = /^\/mediaplans\/mba\/[^/]+\/?$/

/**
 * Live switch values for the gated tools. The chat path reads them from
 * lib/features/server (lib/ava/tools/toolFlags.ts) and passes them in. With
 * none passed (tests, pure callers) the env value is the fallback.
 */
export type AvaToolFlags = { billingRevisions: boolean; trueUp: boolean; dataQuery?: boolean; sharepoint?: boolean; helpers?: boolean; taskProposals?: boolean; mailDrafts?: boolean; planDrafts?: boolean; planEdits?: boolean; inboxScan?: boolean; taintRecord?: boolean; codexMemory?: boolean }

function envToolFlags(): AvaToolFlags {
  return {
    billingRevisions: featureEnvValue("billing_revisions"),
    trueUp: featureEnvValue("true_up"),
    dataQuery: featureEnvValue("ava_data_query"),
    sharepoint: featureEnvValue("ava_sharepoint"),
    codexMemory: false,
    helpers: featureEnvValue("ava_helpers"),
    taskProposals: featureEnvValue("ava_task_proposals"),
    mailDrafts: featureEnvValue("ava_mail_drafts"),
    planDrafts: featureEnvValue("ava_plan_drafts"),
    planEdits: featureEnvValue("ava_plan_edits"),
    inboxScan: featureEnvValue("ava_inbox_scan"),
    taintRecord: featureEnvValue("ava_taint_record") && hasSigningKey("ava-taint"),
  }
}

/** Billing revision tools: billing_revisions on, and only on /finance/* or the MBA detail page. */
// AVA previews only (Luke, 30 Nov, R5 option C): people apply in Change billing timing.
export const BILLING_REVISION_TOOLS = new Set(["preview_billing_revision"])

function billingRevisionToolsOk(pathname: string | undefined, on: boolean): boolean {
  if (!on || !pathname) return false
  return pathname === "/finance" || pathname.startsWith("/finance/") || MBA_DETAIL.test(pathname)
}

/** query_true_up: true_up on, and only on /finance/* or the MBA detail page. */
export const TRUE_UP_TOOLS = new Set(["query_true_up"])

function trueUpToolsOk(pathname: string | undefined, on: boolean): boolean {
  if (!on || !pathname) return false
  return pathname === "/finance" || pathname.startsWith("/finance/") || MBA_DETAIL.test(pathname)
}

/** query_data: ava_data_query on. Not on /tasks (not on its allowlist). */
const DATA_QUERY_TOOLS = new Set(["query_data"])

/** search_client_files: ava_sharepoint on. Not on /tasks (not on its allowlist). */
const SHAREPOINT_TOOLS = new Set(["search_client_files"])

/** get_client_codex_context: codex_ava_memory on (no env fallback). Not on /tasks (not on its allowlist). */
const CODEX_MEMORY_TOOLS = new Set(["get_client_codex_context"])
/** AVA phase 1 decision helpers: ava_helpers on. Not on /tasks (not on its allowlist). */
export const HELPER_TOOLS = new Set(["get_pacing_attention", "get_my_data_quality_items", "get_month_end_status", "get_my_priorities"])

/** propose_codex_task: ava_task_proposals on. A write tag: never tainted, never on an unknown route or /tasks. */
const TASK_PROPOSAL_TOOLS = new Set(["propose_codex_task"])

/** propose_mail_draft: ava_mail_drafts on (R8). A write tag, like task proposals. */
const MAIL_DRAFT_TOOLS = new Set(["propose_mail_draft"])

/** draft_plan_outline: ava_plan_drafts on, and only on the create page (R7, Luke's pick 51). */
const PLAN_DRAFT_TOOLS = new Set(["draft_plan_outline"])

/** propose_plan_edits: ava_plan_edits on, and only on the create and edit pages (Q85-86). */
const PLAN_EDIT_TOOLS = new Set(["propose_plan_edits"])

/**
 * get_my_suggestions: ava_inbox_scan on, and the server taint record trusted (switch ava_taint_record on and the
 * ava-taint signing key set: Q108, Q162, C-195). A capture tool, so /tasks only. Taint record off: no reader.
 */
const INBOX_SCAN_TOOLS = new Set(["get_my_suggestions"])

/** Pathname from PageContext.route — string or `{ pathname }`. Empty/absent → undefined. */
export function pageContextRoutePathname(
  pageContext?: PageContext,
): string | undefined {
  const route = pageContext?.route
  if (typeof route === "string") {
    const trimmed = route.trim()
    return trimmed.length > 0 ? trimmed : undefined
  }
  if (route && typeof route === "object" && typeof route.pathname === "string") {
    const trimmed = route.pathname.trim()
    return trimmed.length > 0 ? trimmed : undefined
  }
  return undefined
}

export function isMediaPlanCreateOrEditRoute(
  pageContext?: PageContext,
): boolean {
  const pathname = pageContextRoutePathname(pageContext)
  if (!pathname) return false
  return MEDIA_PLAN_CREATE.test(pathname) || MEDIA_PLAN_EDIT.test(pathname)
}

/**
 * Where the turn runs and what the conversation has seen (F14, B36).
 * - `clientRoute`: the pathname the widget sends. Pages with no assistant
 *   bridge (Codex /tasks) publish no PageContext, so this is how the server
 *   knows the turn is on /tasks. Only the /tasks allowlist and capture tools
 *   read it; every other rule reads the PageContext route as before.
 * - `tainted`: captured (untrusted) text has entered this conversation.
 *   Every tool that is not a read tool is dropped, on any page.
 * - `tagOf`: tool tags (tests pass a fixture lookup).
 */
export type AvaToolOfferScope = {
  clientRoute?: string
  tainted?: boolean
  /**
   * The chat request named no usable `route` (an old bundle, a direct API
   * call). The server cannot tell whether the conversation has been on
   * /tasks, so the turn gets read tools only and no web search (F14 L1).
   * Only /api/chat-v2 sets it; other callers (campaign-read generation) do
   * not send a route and keep their own rules.
   */
  routeUnknown?: boolean
  tagOf?: AvaToolTagLookup
}

/** True when either the PageContext route or the widget's route is /tasks or under it. */
export function isTasksSurface(pageContext: PageContext | undefined, clientRoute: string | undefined): boolean {
  return isTasksPath(pageContextRoutePathname(pageContext)) || isTasksPath(clientRoute)
}

/**
 * Anthropic server web search: never on /tasks and never in a tainted
 * conversation, because a search query is a way out for injected text.
 */
export function avaWebSearchAllowed(
  pageContext: PageContext | undefined,
  scope: AvaToolOfferScope = {},
): boolean {
  return !scope.tainted && !scope.routeUnknown && !isTasksSurface(pageContext, scope.clientRoute)
}

/**
 * Surface-aware tool offer. Create/edit mega-pages and unknown/absent routes
 * omit `accept_ingest_proposal` (fail closed). Hub and other known routes keep it.
 * `run_scenario` is offered only on `/pacing/*` and `/dashboard/*`.
 * Billing revision tools (BILLING_REVISIONS) and query_true_up (TRUE_UP) are offered only on
 * `/finance/*` and the MBA detail page (never create or edit). query_data needs
 * ava_data_query on; search_client_files needs ava_sharepoint on; HELPER_TOOLS need ava_helpers on;
 * get_client_codex_context needs codex_ava_memory on.
 * `/tasks/*` is an allowlist (TASKS_TOOL_ALLOWLIST plus capture tools); any
 * tool not on it is not offered there (F14, fail closed). Capture tools are
 * offered on `/tasks/*` only. A tainted conversation, and a chat request with
 * no route, keep read tools only.
 */
export function avaToolDefinitionsForPage<T extends { name: string }>(
  definitions: readonly T[],
  pageContext?: PageContext,
  flags: AvaToolFlags = envToolFlags(),
  scope: AvaToolOfferScope = {},
): T[] {
  const pathname = pageContextRoutePathname(pageContext)
  const revisionsOk = billingRevisionToolsOk(pathname, flags.billingRevisions)
  const trueUpOk = trueUpToolsOk(pathname, flags.trueUp)
  const offered = definitions.filter(
    (t) =>
      (revisionsOk || !BILLING_REVISION_TOOLS.has(t.name)) &&
      (trueUpOk || !TRUE_UP_TOOLS.has(t.name)) &&
      (flags.dataQuery === true || !DATA_QUERY_TOOLS.has(t.name)) &&
      (flags.sharepoint === true || !SHAREPOINT_TOOLS.has(t.name)) &&
      (flags.codexMemory === true || !CODEX_MEMORY_TOOLS.has(t.name)) &&
      (flags.helpers === true || !HELPER_TOOLS.has(t.name)) &&
      (flags.taskProposals === true || !TASK_PROPOSAL_TOOLS.has(t.name)) &&
      (flags.mailDrafts === true || !MAIL_DRAFT_TOOLS.has(t.name)) &&
      ((flags.planDrafts === true && Boolean(pathname && MEDIA_PLAN_CREATE.test(pathname))) || !PLAN_DRAFT_TOOLS.has(t.name)) &&
      ((flags.inboxScan === true && flags.taintRecord === true) || !INBOX_SCAN_TOOLS.has(t.name)) &&
      ((flags.planEdits === true && Boolean(pathname && (MEDIA_PLAN_CREATE.test(pathname) || MEDIA_PLAN_EDIT.test(pathname)))) || !PLAN_EDIT_TOOLS.has(t.name)),
  )
  const tagOf = scope.tagOf ?? avaToolTag
  let out = offerForSurface(offered, pageContext)
  if (isTasksSurface(pageContext, scope.clientRoute)) {
    const allowed = new Set<string>(TASKS_TOOL_ALLOWLIST)
    out = out.filter((t) => (allowed.has(t.name) && isReadTool(t.name, tagOf)) || isCaptureTool(t.name, tagOf))
  } else {
    out = out.filter((t) => !tagOf(t.name)?.capture)
  }
  if (scope.routeUnknown) {
    out = out.filter((t) => isReadTool(t.name, tagOf))
  } else if (scope.tainted) {
    // Q82: a proposal-only tool stays; its card shows everything and the person's press is the confirm.
    out = out.filter((t) => isReadTool(t.name, tagOf) || isProposalOnlyTool(t.name, tagOf))
  }
  return out
}

function offerForSurface<T extends { name: string }>(
  definitions: readonly T[],
  pageContext?: PageContext,
): T[] {
  const surface =
    pageContext?.state && typeof pageContext.state === "object"
      ? String((pageContext.state as { surface?: unknown }).surface ?? "")
      : ""
  if (surface === CAMPAIGN_READ_GENERATE_SURFACE) {
    const allowed = new Set<string>(CAMPAIGN_READ_GENERATE_TOOLS)
    return definitions.filter((t) => allowed.has(t.name))
  }
  const pathname = pageContextRoutePathname(pageContext)
  const scenarioOk =
    Boolean(pathname) &&
    (pathname!.startsWith("/pacing") || pathname!.startsWith("/dashboard"))
  if (!pathname || isMediaPlanCreateOrEditRoute(pageContext)) {
    return definitions.filter(
      (t) => t.name !== "accept_ingest_proposal" && t.name !== "run_scenario",
    )
  }
  if (!scenarioOk) {
    return definitions.filter((t) => t.name !== "run_scenario")
  }
  return [...definitions]
}
