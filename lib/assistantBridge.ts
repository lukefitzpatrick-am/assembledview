import type { PageContext } from "@/lib/ava/types"
import type { AvaPlanEdits, AvaPlanOutline } from "@/lib/ava/tools/types"
import type { PlanEditLine } from "@/lib/ava/lineItems/planEditOps"

type AssistantActionHandlers = {
  /**
   * Update the budget for a specific burst within a media type.
   * Expected payload shape:
   * { action: "updateBurstBudget", mediaType: string, burstIndex: number, budget: number }
   */
  updateBurstBudget?: (payload: {
    mediaType: string
    burstIndex?: number
    budget: number
  }) => Promise<string | void> | string | void
  /**
   * Generic field setter using known ids or selectors.
   * Supports { fieldId, selector, value } (string/number/boolean).
   */
  setField?: (payload: {
    fieldId?: string
    selector?: string
    value: any
  }) => Promise<string | void> | string | void
  /**
   * Generic click action by selector.
   */
  click?: (payload: { selector: string }) => Promise<string | void> | string | void
  /**
   * Generic select option action by selector and value.
   */
  select?: (payload: {
    selector: string
    value: string
  }) => Promise<string | void> | string | void
  /**
   * Generic toggle (checkbox/switch) by selector.
   */
  toggle?: (payload: {
    selector: string
    value: boolean
  }) => Promise<string | void> | string | void
  /**
   * Bulk-replace (or append) line items for a media container after AVA plan parse.
   */
  setLineItems?: (payload: {
    channel: "radio" | "ooh"
    items: Record<string, unknown>[]
    replace?: boolean
    ingestStageId?: string
  }) => Promise<string | void> | string | void
  /**
   * Read current grid line items for a channel (AVA adjust_line_items → server).
   */
  getLineItems?: (payload: {
    channel: "radio" | "ooh"
  }) => Promise<{ items: Record<string, unknown>[] }> | { items: Record<string, unknown>[] }
  /** R7: Fill form on AVA's outline card (create page only). Saves nothing. */
  applyPlanOutline?: (outline: AvaPlanOutline) => Promise<string> | string
  /** Q85: the plan's digital lines, compact, for propose_plan_edits (create and edit pages). */
  getPlanLines?: () => PlanEditLine[]
  /** Q778: the plan's campaign dates, local YYYY-MM-DD, or null when not set. */
  getPlanCampaign?: () => { start: string; end: string } | null
  /** Q85: Apply on Ava's edit card. Changes the form's lines; saves nothing. */
  applyPlanEdits?: (edits: AvaPlanEdits) => Promise<string> | string
}

export type AssistantContext = {
  summary?: unknown
  actions?: AssistantActionHandlers
  pageContext?: PageContext
}

const GLOBAL_KEY = "__AV_ASSISTANT__"
const OPEN_CHAT_EVENT = "ava:open-chat"

export type OpenAvaChatDetail = {
  message: string
}

export function getAssistantContext(): AssistantContext | undefined {
  if (typeof window === "undefined") return undefined
  return (window as any)[GLOBAL_KEY]
}

export function setAssistantContext(next: AssistantContext) {
  if (typeof window === "undefined") return
  const current = getAssistantContext()
  ;(window as any)[GLOBAL_KEY] = {
    ...(current || {}),
    ...next,
    actions: {
      ...(current?.actions || {}),
      ...(next.actions || {}),
    },
  }
}

/** Clear bridge state when a provider page unmounts (avoids stale PageContext). */
export function clearAssistantContext() {
  if (typeof window === "undefined") return
  delete (window as any)[GLOBAL_KEY]
}

/** Close callbacks of open windows that hold an "open AVA" button (C-349). */
const avaHostWindowClosers = new Set<() => void>()

/**
 * C-349: AVA (`z-assistant` 50) sits under windows (`z-modal` 60 and up), so a
 * dialog, sheet or slide-over that holds an "open AVA" button registers its
 * close while open. `openAvaChat` closes every registered window first.
 * Returns the unregister function. Use `useCloseOnAvaOpen` from components.
 */
export function registerAvaHostWindow(close: () => void): () => void {
  avaHostWindowClosers.add(close)
  return () => {
    avaHostWindowClosers.delete(close)
  }
}

/**
 * Open the Ava chat widget and send a visible first user message.
 * Closes any registered host window first (C-349).
 * ChatWidget subscribes via `subscribeAvaChatOpen`.
 */
export function openAvaChat(detail: OpenAvaChatDetail) {
  if (typeof window === "undefined") return
  const message = detail?.message?.trim()
  if (!message) return
  for (const close of [...avaHostWindowClosers]) close()
  window.dispatchEvent(
    new CustomEvent(OPEN_CHAT_EVENT, {
      detail: { message } satisfies OpenAvaChatDetail,
    }),
  )
}

export function subscribeAvaChatOpen(
  handler: (detail: OpenAvaChatDetail) => void,
): () => void {
  if (typeof window === "undefined") return () => {}
  const listener = (event: Event) => {
    const custom = event as CustomEvent<OpenAvaChatDetail>
    const message = custom.detail?.message?.trim()
    if (!message) return
    handler({ message })
  }
  window.addEventListener(OPEN_CHAT_EVENT, listener)
  return () => window.removeEventListener(OPEN_CHAT_EVENT, listener)
}

const TOGGLE_PANEL_EVENT = "ava:toggle-panel"

/** The header's Ask Ava button opens or closes the docked panel. */
export function toggleAvaPanel() {
  if (typeof window === "undefined") return
  for (const close of [...avaHostWindowClosers]) close()
  window.dispatchEvent(new Event(TOGGLE_PANEL_EVENT))
}

export function subscribeAvaPanelToggle(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {}
  window.addEventListener(TOGGLE_PANEL_EVENT, handler)
  return () => window.removeEventListener(TOGGLE_PANEL_EVENT, handler)
}
