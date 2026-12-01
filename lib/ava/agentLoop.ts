import Anthropic from "@anthropic-ai/sdk";
import {
  getAnthropicClient,
  AVA_MAX_TOOL_ITERATIONS,
} from "./anthropic";
import {
  anthropicParamsFor,
  completeClaudeMessage,
  resolveTurnProfile,
  type AvaModelProfileName,
} from "./modelConfig";
import { AVA_TOOL_DEFINITIONS, getToolByName } from "./tools/registry";
import { readAvaToolFlags } from "./tools/toolFlags";
import {
  avaToolDefinitionsForPage,
  avaWebSearchAllowed,
  type AvaToolFlags,
  type AvaToolOfferScope,
} from "./tools/pageToolOffer";
import { avaToolTag, taintsConversation, type AvaToolTagLookup } from "./tools/toolAccess";
import { frameCaptureToolOutput } from "./taintRules";
import type AvaTool from "./tools/types";
import type { AvaActionProposal, AvaPlanEdits, AvaPlanOutline, AvaToolContext } from "./tools/types";
import type { PageContext } from "@/lib/ava/types";
import type { ChatFileAttachment, ChatInterviewQuestion, FormPatch } from "@/lib/ava/types";
import type { CapturedLineItemsLoad } from "@/lib/ava/autopopulate/types";

export type AvaAgentInput = {
  systemPrompt: string;
  messages: Anthropic.MessageParam[];
  /**
   * Runtime tool state; `pageContext` is a {@link PageContext} snapshot when present.
   */
  context: AvaToolContext;
  /** Append Anthropic server `web_search` (admin AVA chats). Never on /tasks (F14). */
  enableWebSearch?: boolean;
  /**
   * Pathname the chat widget sent. Pages with no assistant bridge (/tasks)
   * publish no PageContext; the /tasks allowlist reads this (F14).
   */
  clientRoute?: string;
  /**
   * Captured (untrusted) text already entered this conversation (marker or
   * history notice, lib/ava/taintRules.ts). Write tools and web search are
   * not offered for the whole turn.
   */
  tainted?: boolean;
  /**
   * The chat request named no route: read tools only, no web search (F14 L1).
   * Set by /api/chat-v2 only.
   */
  routeUnknown?: boolean;
  /** Tests inject tools (a capture fixture). Production uses the registry. */
  toolCatalog?: AvaToolCatalog;
  /**
   * `report` for campaign-read generation. Chat stays `chat` until a report
   * skill is loaded into the message history, then the rest of the turn uses
   * the report profile.
   */
  profile?: AvaModelProfileName;
  /** Tests inject a client. Production uses {@link getAnthropicClient}. */
  client?: Anthropic;
  /** Stop: aborts the Claude call and runs no further tool. A tool already running finishes. */
  signal?: AbortSignal;
  /** Called as each offered client tool starts (the chat's status line). */
  onToolStart?: (name: string) => void;
  /**
   * Live reply text (R10): a delta, or null to clear what was shown (the call
   * went on to a tool). Only calls made while the turn is untainted stream, so
   * a tainted reply is never shown before `finaliseTaintedReply` cleans it.
   */
  onText?: (delta: string | null) => void;
};

/** The tools a turn can offer and run, with their access tags. */
export type AvaToolCatalog = {
  definitions: readonly Anthropic.Tool[];
  getTool: (name: string) => AvaTool | undefined;
  tagOf: AvaToolTagLookup;
};

const REGISTRY_CATALOG: AvaToolCatalog = {
  definitions: AVA_TOOL_DEFINITIONS,
  getTool: getToolByName,
  tagOf: avaToolTag,
};

export type AvaAgentResult = {
  replyText: string;
  patch: FormPatch | null;
  lineItemsLoad: CapturedLineItemsLoad | null;
  /** Display-only; never written into Anthropic message history. */
  attachments: ChatFileAttachment[] | null;
  /** Display-only; never written into Anthropic message history. */
  questions: ChatInterviewQuestion[] | null;
  /** An AVA proposal for the chat card (R4); the person confirms it there. */
  actionProposal: AvaActionProposal | null;
  /** R7 outline card (create page). */
  planOutline: AvaPlanOutline | null;
  /** Q85 edit card (create and edit pages). */
  planEdits: AvaPlanEdits | null;
  /** Preview tokens for the widget to send back with the next message (security L10). */
  previewTokens: AvaToolContext["capturedPreviewTokens"] | null;
  toolCalls: Array<{ name: string; input: unknown; resultPreview: string }>;
  /** Staged ingest id was sent but the package is missing or past expires_at. */
  ingestStageMissing?: boolean;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheCreationInputTokens: number;
    cacheReadInputTokens: number;
  };
  /** The conversation is tainted after this turn (it came in tainted, or a capture tool ran). */
  tainted: boolean;
  /** A capture tool ran in this turn. */
  taintedThisTurn: boolean;
  /** Profile, model and effort of the call that produced the reply. */
  profile: AvaModelProfileName;
  model: string;
  effort: string;
};

const FALLBACK_REPLY = "I did not produce a response. Please try again.";

const TOOL_LIMIT_REPLY =
  "I hit the tool call limit before finishing. Please try a simpler request or ask me to continue.";

const WEB_SEARCH_TOOL: Anthropic.WebSearchTool20250305 = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 3,
};

function buildTools(
  catalog: AvaToolCatalog,
  enableWebSearch: boolean,
  pageContext: PageContext | undefined,
  flags: AvaToolFlags,
  scope: AvaToolOfferScope,
): Anthropic.ToolUnion[] {
  const definitions = avaToolDefinitionsForPage(catalog.definitions, pageContext, flags, {
    ...scope,
    tagOf: catalog.tagOf,
  });
  if (!enableWebSearch || !avaWebSearchAllowed(pageContext, scope)) return definitions;
  return [...definitions, WEB_SEARCH_TOOL];
}

const PAUSED_SEARCH_REPLY =
  "I stopped the web search part-way. Ask again and I will answer from what I found.";

function hasWebSearchResult(content: unknown): boolean {
  return (
    Array.isArray(content) &&
    content.some(
      (block) =>
        !!block &&
        typeof block === "object" &&
        ((block as { type?: unknown }).type === "web_search_tool_result" ||
          ((block as { type?: unknown }).type === "server_tool_use" &&
            (block as { name?: unknown }).name === "web_search")),
    )
  );
}

function isClientToolUse(
  block: Anthropic.ContentBlock,
): block is Anthropic.ToolUseBlock {
  return (
    !!block &&
    typeof block === "object" &&
    (block as Anthropic.ContentBlock).type === "tool_use"
  );
}

/** Structured failure string for the model — never crash the turn on a tool throw/timeout. */
function formatToolFailure(toolName: string, rawMessage: string): string {
  const safe = rawMessage
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  const message = safe.length > 0 ? safe : "unexpected error";
  return `Tool ${toolName} failed: ${message}`;
}

function truncatePreview(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen);
}

function isTextBlock(
  block: Anthropic.ContentBlock,
): block is Anthropic.TextBlock {
  return block.type === "text";
}

/** Reply text only. Thinking blocks stay in the content array and are not spoken. */
function extractFirstTextBlock(
  content: Anthropic.ContentBlock[] | null | undefined,
): string | null {
  if (!content?.length) return null;
  for (const block of content) {
    if (block && typeof block === "object" && isTextBlock(block)) {
      if (typeof block.text === "string") return block.text;
    }
  }
  return null;
}

function extractAllTextBlocks(
  content: Anthropic.ContentBlock[] | null | undefined,
): string {
  if (!content?.length) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (block && typeof block === "object" && isTextBlock(block)) {
      if (typeof block.text === "string" && block.text.length > 0) {
        parts.push(block.text);
      }
    }
  }
  return parts.join("\n\n");
}

function accumulateUsage(
  acc: AvaAgentResult["usage"],
  usage: Anthropic.Usage | null | undefined,
): void {
  if (!usage || typeof usage !== "object") return;
  acc.inputTokens += Number(usage.input_tokens) || 0;
  acc.outputTokens += Number(usage.output_tokens) || 0;
  acc.cacheCreationInputTokens +=
    Number(usage.cache_creation_input_tokens) || 0;
  acc.cacheReadInputTokens += Number(usage.cache_read_input_tokens) || 0;
}

function captureAttachments(
  context: AvaToolContext,
  attachments: ChatFileAttachment[] | undefined,
): void {
  if (!attachments?.length) return;
  context.capturedAttachments = [
    ...(context.capturedAttachments ?? []),
    ...attachments,
  ];
}

function captureQuestions(
  context: AvaToolContext,
  questions: ChatInterviewQuestion[] | undefined,
): void {
  if (!questions?.length) return;
  // Latest interview call wins for this turn (one current question batch).
  context.capturedQuestions = questions;
}

type TurnTaint = { tainted: boolean; taintedThisTurn: boolean };

function finishTurn(
  replyText: string,
  context: AvaToolContext,
  toolCalls: AvaAgentResult["toolCalls"],
  usage: AvaAgentResult["usage"],
  call: { profile: AvaModelProfileName; model: string; effort: string },
  taint: TurnTaint,
): AvaAgentResult {
  return {
    replyText,
    patch: context.capturedPatch,
    lineItemsLoad: context.capturedLineItemsLoad,
    attachments: context.capturedAttachments?.length
      ? context.capturedAttachments
      : null,
    questions: context.capturedQuestions?.length
      ? context.capturedQuestions
      : null,
    actionProposal: context.capturedActionProposal ?? null,
    planOutline: context.capturedPlanOutline ?? null,
    planEdits: context.capturedPlanEdits ?? null,
    previewTokens: context.capturedPreviewTokens ?? null,
    toolCalls,
    ingestStageMissing: context.ingestStageMissing === true,
    usage,
    tainted: taint.tainted,
    taintedThisTurn: taint.taintedThisTurn,
    profile: call.profile,
    model: call.model,
    effort: call.effort,
  };
}

export async function runAvaAgent(
  input: AvaAgentInput,
): Promise<AvaAgentResult> {
  try {
    const client = input.client ?? getAnthropicClient();

    const system: Anthropic.TextBlockParam[] = [
      {
        type: "text",
        text: input.systemPrompt,
        cache_control: { type: "ephemeral" },
      },
    ];

    const messages: Anthropic.MessageParam[] = [...input.messages];

    const usage: AvaAgentResult["usage"] = {
      inputTokens: 0,
      outputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    };

    const toolCalls: AvaAgentResult["toolCalls"] = [];
    let call: { profile: AvaModelProfileName; model: string; effort: string } = {
      profile: input.profile === "report" ? "report" : "chat",
      model: "",
      effort: "",
    };
    const catalog = input.toolCatalog ?? REGISTRY_CATALOG;
    const flags = await readAvaToolFlags();
    const taint: TurnTaint = { tainted: input.tainted === true, taintedThisTurn: false };
    // Rebuilt when a capture tool taints the turn: write tools and web search go.
    const offerTools = () =>
      buildTools(catalog, input.enableWebSearch === true, input.context.pageContext, flags, {
        clientRoute: input.clientRoute,
        tainted: taint.tainted,
        routeUnknown: input.routeUnknown === true,
      });
    const namesOf = (list: Anthropic.ToolUnion[]) =>
      new Set(
        list.flatMap((tool) =>
          "name" in tool && typeof tool.name === "string" && tool.name ? [tool.name] : [],
        ),
      );
    let tools = offerTools();
    let offeredNames = namesOf(tools);

    for (let iter = 0; iter < AVA_MAX_TOOL_ITERATIONS; iter++) {
      input.signal?.throwIfAborted();
      const profile = resolveTurnProfile(messages, input.profile);
      const params = anthropicParamsFor(profile);
      const onText = !taint.tainted ? input.onText : undefined;
      const response = await completeClaudeMessage(
        client,
        profile,
        { system, tools, messages },
        input.signal || onText
          ? { ...(input.signal ? { signal: input.signal } : {}), ...(onText ? { onText } : {}) }
          : undefined,
      );
      // Text before a tool call or a server pause is not the reply: clear it.
      if (onText && (response.stop_reason === "tool_use" || response.stop_reason === "pause_turn")) {
        onText(null);
      }
      call = {
        profile,
        model: response.model,
        effort: params.output_config.effort,
      };

      accumulateUsage(usage, response.usage);

      // Web pages are untrusted text: a search result taints the turn like a capture
      // tool, before any tool call in the same response runs (M2).
      if (!taint.tainted && hasWebSearchResult(response.content)) {
        taint.tainted = true;
        taint.taintedThisTurn = true;
        tools = offerTools();
        offeredNames = namesOf(tools);
      }

      const stopReason = response.stop_reason;

      if (stopReason === "end_turn" || stopReason === "stop_sequence") {
        const replyText =
          extractFirstTextBlock(response.content) ?? FALLBACK_REPLY;
        return finishTurn(replyText, input.context, toolCalls, usage, call, taint);
      }

      // Anthropic server tools (web_search) may pause until the next request.
      if (stopReason === "pause_turn") {
        // The search tainted the turn and is no longer offered: continuing would
        // resend an open search call without its tool. End with what we have (M2).
        if (!offeredNames.has("web_search") && hasWebSearchResult(response.content)) {
          const replyText = extractFirstTextBlock(response.content) ?? PAUSED_SEARCH_REPLY;
          return finishTurn(replyText, input.context, toolCalls, usage, call, taint);
        }
        // Full content array, thinking blocks included and unmodified.
        messages.push({
          role: "assistant",
          content: response.content as Anthropic.ContentBlockParam[],
        });
        toolCalls.push({
          name: "web_search",
          input: { note: "server_tool_pause_turn" },
          resultPreview: "pause_turn (server web_search)",
        });
        continue;
      }

      if (stopReason === "tool_use") {
        // Full content array, thinking blocks included and unmodified.
        messages.push({
          role: "assistant",
          content: response.content as Anthropic.ContentBlockParam[],
        });

        const toolUseBlocks: Anthropic.ToolUseBlock[] = [];
        if (Array.isArray(response.content)) {
          for (const block of response.content) {
            if (isClientToolUse(block)) {
              toolUseBlocks.push(block);
            }
          }
        }

        if (toolUseBlocks.length === 0) {
          // Server-only tool turn (e.g. web_search finished in-content) — continue.
          const replyText = extractAllTextBlocks(response.content);
          if (replyText) {
            return finishTurn(replyText, input.context, toolCalls, usage, call, taint);
          }
          continue;
        }

        const toolResultContent: Anthropic.ToolResultBlockParam[] = [];

        for (const block of toolUseBlocks) {
          const name =
            typeof block.name === "string" ? block.name : String(block.name);
          const toolInput = block.input;
          const toolUseId =
            typeof block.id === "string" ? block.id : String(block.id);

          let resultContent: string;
          let resultIsError: boolean;

          // Never locally execute Anthropic server tools.
          if (name === "web_search") {
            resultContent = formatToolFailure(
              name,
              "web_search is a server tool and should not be executed client-side",
            );
            resultIsError = true;
            toolCalls.push({
              name,
              input: toolInput,
              resultPreview: truncatePreview(resultContent, 200),
            });
            toolResultContent.push({
              type: "tool_result",
              tool_use_id: toolUseId,
              content: resultContent,
              is_error: resultIsError,
            });
            continue;
          }

          const tool = catalog.getTool(name);
          if (!tool || !offeredNames.has(name)) {
            resultContent = formatToolFailure(
              name,
              tool ? `Tool ${name} is not available on this surface` : `Unknown tool: ${name}`,
            );
            resultIsError = true;
          } else {
            input.signal?.throwIfAborted();
            input.onToolStart?.(name);
            try {
              const executed = await tool.execute(toolInput, input.context);
              resultContent = executed.content;
              resultIsError = executed.isError ?? false;
              if (taintsConversation(name, catalog.tagOf)) {
                // Untrusted captured text: strip links and images, frame it,
                // and taint the conversation before any later call (F14).
                resultContent = frameCaptureToolOutput(name, resultContent);
                if (!taint.tainted) {
                  taint.tainted = true;
                  taint.taintedThisTurn = true;
                  tools = offerTools();
                  offeredNames = namesOf(tools);
                }
              }
              if (executed.ingestStageMissing) {
                input.context.ingestStageMissing = true;
              }
              if (!resultIsError) {
                captureAttachments(input.context, executed.attachments);
                captureQuestions(input.context, executed.questions);
              }
              if (resultIsError) {
                resultContent = formatToolFailure(name, resultContent);
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              resultContent = formatToolFailure(name, msg);
              resultIsError = true;
              if (taintsConversation(name, catalog.tagOf) && !taint.tainted) {
                // A failed capture read may still echo captured text: taint anyway.
                taint.tainted = true;
                taint.taintedThisTurn = true;
                tools = offerTools();
                offeredNames = namesOf(tools);
              }
            }
          }

          toolCalls.push({
            name,
            input: toolInput,
            resultPreview: truncatePreview(resultContent, 200),
          });

          toolResultContent.push({
            type: "tool_result",
            tool_use_id: toolUseId,
            content: resultContent,
            is_error: resultIsError,
          });
        }

        messages.push({ role: "user", content: toolResultContent });

        continue;
      }

      if (stopReason === "max_tokens") {
        const partial = extractAllTextBlocks(response.content);
        console.error("[ava] stop", {
          stopReason,
          iter,
          toolCallCount: toolCalls.length,
          outputTokens: usage.outputTokens,
        });
        if (partial.length > 0) {
          return finishTurn(
            `${partial}\n\n[Reply hit the length limit — say "continue" for the rest.]`,
            input.context,
            toolCalls,
            usage,
            call,
            taint,
          );
        }
        return finishTurn(
          "That answer exceeded my reply limit before I could write anything. Ask me for a shorter cut (e.g. one section at a time).",
          input.context,
          toolCalls,
          usage,
          call,
          taint,
        );
      }

      const replyFromBlocks = extractAllTextBlocks(response.content);
      console.error("[ava] stop", {
        stopReason,
        iter,
        toolCallCount: toolCalls.length,
        outputTokens: usage.outputTokens,
      });
      const replyText =
        replyFromBlocks.length > 0 ? replyFromBlocks : FALLBACK_REPLY;
      return finishTurn(replyText, input.context, toolCalls, usage, call, taint);
    }

    return finishTurn(TOOL_LIMIT_REPLY, input.context, toolCalls, usage, call, taint);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`AVA agent loop failed: ${message}`);
  }
}
