"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { getAssistantContext, subscribeAvaChatOpen, subscribeAvaPanelToggle } from "@/lib/assistantBridge"
import { pageStarterChips } from "@/lib/ava/pageStarterChips"
import { coerceChatFileAttachments } from "@/lib/ava/chatFileAttachment"
import { newConversationId, shouldResetConversationOnRouteChange } from "@/lib/ava/conversationScope"
import { AVA_TAINT_NOTICE, historyHasTaintNotice } from "@/lib/ava/taintRules"
import { readChatTurn, toolStepLabel } from "@/lib/ava/readChatTurn"
import {
  coerceChatInterviewQuestions,
  displayMiAnswerText,
  lockChatQuestionAnswer,
} from "@/lib/ava/chatInterviewQuestion"
import type { ChatFileAttachment, FormPatch, ModelChatReply, PageContext } from "@/lib/ava/types"
import type { CapturedLineItemsLoad } from "@/lib/ava/autopopulate/types"
import type { PendingParsedPlan } from "@/lib/ava/tools/types"
import { writeIngestStageToSession } from "@/lib/mediaplans/ingest/ingestStageClient"
import { ingestParseReviewPath } from "@/lib/mediaplans/ingest/ingestParseReviewPath"
import {
  applyIngestStageMissingMeta,
  buildIngestProposalPrompt,
  buildIngestUploadUserMessage,
  buildPendingIngestPayload,
  pendingIngestChipCopy,
  type PendingIngestPayload,
} from "@/lib/ava/ingestUploadTurn"
import type { ChatMode } from "@/lib/ava/modes"
import { AvaMediaMathPanel } from "@/components/ava/AvaMediaMathPanel"
import { ScenarioPlannerDrawer } from "@/components/pacing/scenario/ScenarioPlannerDrawer"
import { ChatAssistantTurn } from "@/components/ava/ChatAssistantTurn"
import { ChatThinkingIndicator } from "@/components/ava/ChatThinkingIndicator"
import { ChatActionCard, type ChatActionState } from "@/components/ava/ChatActionCard"
import { PlanOutlineCard } from "@/components/ava/PlanOutlineCard"
import { LineLoadCard } from "@/components/ava/LineLoadCard"
import { PlanEditCard } from "@/components/ava/PlanEditCard"
import { AvaRecentChats } from "@/components/ava/AvaRecentChats"
import { coerceSavedMessages } from "@/lib/ava/chats/transcript"
import type { AvaActionProposal, AvaPlanEdits, AvaPlanOutline } from "@/lib/ava/tools/types"
import type { PlanEditLine } from "@/lib/ava/lineItems/planEditOps"
import { ChatUserMessage } from "@/components/ava/ChatUserMessage"
import { ChatQuestionCard, type ChatQuestionCardState } from "@/components/ChatQuestionCard"
import {
  Calculator,
  ChevronDown,
  SlidersHorizontal,
  ChevronUp,
  FileSpreadsheet,
  History,
  Maximize2,
  MessageSquarePlus,
  PanelBottom,
  PanelBottomClose,
  Paperclip,
  X,
} from "lucide-react"

type PendingIngestClient = PendingIngestPayload

type IngestUploadProposal = {
  fileName: string
  text: string
  confirmLabel: string
  dismissLabel: string
}

const SIZE_PRESETS = {
  compact: { w: 384, h: 480 },
  large: { w: 560, h: 640 },
  max: { w: 0, h: 0 }, // resolved at apply time
} as const

type PanelSize = { w: number; h: number }
type SizePresetKey = keyof typeof SIZE_PRESETS

const MIN_W = 320
const MIN_H = 380
const PANEL_SIZE_KEY = "ava:panel-size"
const CALC_OPEN_KEY = "ava:calc-open"

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function resolveMaxPreset(): PanelSize {
  if (typeof window === "undefined") return { w: 1100, h: 900 }
  return {
    w: Math.min(Math.floor(window.innerWidth * 0.9), 1100),
    h: Math.min(Math.floor(window.innerHeight * 0.85), 900),
  }
}

function clampPanelSize(size: PanelSize): PanelSize {
  if (typeof window === "undefined") {
    return {
      w: clamp(size.w, MIN_W, 1100),
      h: clamp(size.h, MIN_H, 900),
    }
  }
  return {
    w: clamp(size.w, MIN_W, window.innerWidth - 48),
    h: clamp(size.h, MIN_H, window.innerHeight - 48),
  }
}

function readStoredPanelSize(): PanelSize {
  if (typeof window === "undefined") return SIZE_PRESETS.compact
  try {
    const raw = localStorage.getItem(PANEL_SIZE_KEY)
    if (!raw) return SIZE_PRESETS.compact
    const parsed = JSON.parse(raw) as Partial<PanelSize>
    if (typeof parsed?.w !== "number" || typeof parsed?.h !== "number") {
      return SIZE_PRESETS.compact
    }
    return clampPanelSize({ w: parsed.w, h: parsed.h })
  } catch {
    return SIZE_PRESETS.compact
  }
}

function persistPanelSize(size: PanelSize) {
  if (typeof window === "undefined") return
  try {
    localStorage.setItem(PANEL_SIZE_KEY, JSON.stringify(size))
  } catch {
    // ignore quota / private mode
  }
}

function readStoredCalcOpen(): boolean {
  if (typeof window === "undefined") return false
  try {
    return localStorage.getItem(CALC_OPEN_KEY) === "true"
  } catch {
    return false
  }
}

function persistCalcOpen(open: boolean) {
  if (typeof window === "undefined") return
  try {
    localStorage.setItem(CALC_OPEN_KEY, open ? "true" : "false")
  } catch {
    // ignore quota / private mode
  }
}

type ChatUiMessage = {
  role: "user" | "assistant"
  content: string
  /** Reply from a tainted conversation: rendered with link text only. */
  linksAsText?: boolean
  createdAt?: number
  /** Display-only; never sent back to /api/chat-v2. */
  attachments?: ChatFileAttachment[]
  /** Display-only interview cards; never sent back to /api/chat-v2. */
  questions?: ChatQuestionCardState[]
  /** R4: an AVA proposal the person confirms here; never sent back to /api/chat-v2. */
  actionProposal?: AvaActionProposal
  actionState?: ChatActionState
  /** R7: AVA's plan outline; Fill form sets the create form. Never sent back. */
  planOutline?: AvaPlanOutline
  /** C-504: lines for the form, loaded only on the person's press, on the page they were made for. */
  lineItemsLoad?: CapturedLineItemsLoad
  lineItemsRoute?: string
  /** Q85: Ava's plan line edits; Apply changes the form on the page they were made for. Never sent back. */
  planEdits?: AvaPlanEdits
}

const TURN_SEPARATOR_GAP_MS = 10 * 60 * 1000

function formatTurnStamp(ts: number): string {
  return new Date(ts).toLocaleString("en-AU", {
    hour: "numeric",
    minute: "2-digit",
  })
}

function shouldShowTurnSeparator(messages: ChatUiMessage[], idx: number): boolean {
  if (messages.length < 4) return false
  const current = messages[idx]?.createdAt
  if (idx === 0) return true
  const prev = messages[idx - 1]?.createdAt
  if (!current || !prev) return false
  return current - prev >= TURN_SEPARATOR_GAP_MS
}

/** Minimal chat message shape previously imported from openai (type-only). */
type ChatApiMessage = {
  role: string
  content?: unknown
}

function pageContextMbaNumber(pageContext?: PageContext): string | undefined {
  const mba = pageContext?.entities?.mbaNumber
  if (typeof mba !== "string") return undefined
  const trimmed = mba.trim()
  return trimmed || undefined
}

type ChatWidgetProps = {
  getPageContext?: () => Promise<PageContext | undefined> | PageContext | undefined
  pageContext?: PageContext
  saveSelector?: string
  mode?: ChatMode
  initialMessages?: ChatApiMessage[]
  className?: string
  /**
   * Current pathname (ClientLayout). Sent as `route` so the server applies the
   * /tasks tool allowlist on pages with no assistant bridge (F14).
   */
  routePath?: string
}

const PANEL_OPEN_KEY = "ava:panel-open"

const STARTER_CHIPS: Record<ChatMode, string[]> = {
  general: [
    "How is pacing looking for this client?",
    "What fees are set on this client?",
    "What's the affinity methodology?",
  ],
  mediaplan_create: [
    "Help me fill the campaign basics",
    "What's a sensible media mix to start?",
    "Set the campaign name from the brief",
  ],
  mediaplan_edit: [
    "Summarise this media plan",
    "Show creative assets for this MBA",
    "Preview naming for the line items",
  ],
}

function toUiMessages(messages: ChatApiMessage[]): ChatUiMessage[] {
  const out: ChatUiMessage[] = []
  let tainted = false
  for (const msg of messages) {
    if (msg.role !== "user" && msg.role !== "assistant") continue
    const content = typeof msg.content === "string" ? msg.content : ""
    if (!content) continue
    if (msg.role === "assistant" && content.includes(AVA_TAINT_NOTICE)) tainted = true
    out.push(msg.role === "assistant" && tainted ? { role: msg.role, content, linksAsText: true } : { role: msg.role, content })
  }
  return out
}

function toApiMessages(messages: ChatUiMessage[]): ChatApiMessage[] {
  return messages.map((msg) => ({ role: msg.role, content: msg.content }))
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function ChatFileCard({ attachment }: { attachment: ChatFileAttachment }) {
  const [isDownloading, setIsDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const sizeLabel =
    typeof attachment.sizeBytes === "number" ? formatFileSize(attachment.sizeBytes) : null
  const expiryHint =
    typeof attachment.expiresInMinutes === "number" && attachment.expiresInMinutes > 0
      ? `link expires in ~${Math.round(attachment.expiresInMinutes)} minutes`
      : null

  async function handleDownload() {
    if (isDownloading) return
    setDownloadError(null)
    setIsDownloading(true)
    try {
      // Fetch-to-blob (not <a href>) so the MBA edit unsaved-changes guard
      // never sees a same-origin navigation and the page stays mounted.
      const response = await fetch(attachment.url, { credentials: "include" })
      if (response.status === 401 || response.status === 403) {
        throw new Error("Download expired or not authorised — ask Ava to export again.")
      }
      if (!response.ok) {
        throw new Error("Download failed. Please try again.")
      }
      const blob = await response.blob()
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = objectUrl
      link.download = attachment.fileName
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(objectUrl)
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Download failed")
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <div className="mr-auto flex w-full min-w-0 max-w-full flex-col gap-1">
      <div className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 shadow-e1">
        <FileSpreadsheet className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{attachment.fileName}</p>
          <p className="text-xs text-muted-foreground">
            {[sizeLabel, expiryHint].filter(Boolean).join(" · ") || "Download ready"}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={isDownloading}
          onClick={() => void handleDownload()}
        >
          {isDownloading ? "Downloading…" : "Download"}
        </Button>
      </div>
      {downloadError ? <p className="text-xs text-destructive">{downloadError}</p> : null}
    </div>
  )
}

export function ChatWidget({
  getPageContext,
  pageContext,
  saveSelector,
  mode = "general",
  initialMessages = [],
  className,
  routePath,
}: ChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [isCollapsed, setIsCollapsed] = useState(false)
  const [isSending, setIsSending] = useState(false)
  // ava_streaming: the running tool's label, and Stop for the turn in flight.
  const [toolStep, setToolStep] = useState<string | null>(null)
  /** Reply text as it streams (ava_streaming); the finished turn replaces it. */
  const [draftReply, setDraftReply] = useState("")
  const stopRef = useRef<AbortController | null>(null)
  const [input, setInput] = useState("")
  const [messages, setMessages] = useState<ChatUiMessage[]>(() => toUiMessages(initialMessages))
  /** This conversation's id; a new chat gets a new one (F14). */
  const conversationIdRef = useRef<string>(newConversationId())
  /** Signed taint marker from the server once captured content entered this chat (F14). */
  const taintMarkerRef = useRef<string | null>(null)
  // Security L10: preview tokens from the last reply go back with the next message only.
  const previewTokensRef = useRef<Record<string, string> | null>(null)
  /**
   * The server said captured content entered this chat (meta.tainted, a
   * marker, or the notice in the history). No reply may drive the page
   * bridge from then on (F14 M2). Cleared only by a new conversation.
   */
  const conversationTaintedRef = useRef<boolean>(historyHasTaintNotice(initialMessages))
  const previousRouteRef = useRef<string | undefined>(routePath)
  const [error, setError] = useState<string | null>(null)
  const [pendingParsedPlan, setPendingParsedPlan] = useState<PendingParsedPlan | null>(null)
  const pendingParsedPlanRef = useRef<PendingParsedPlan | null>(null)
  const [pendingIngest, setPendingIngest] = useState<PendingIngestClient | null>(null)
  const pendingIngestRef = useRef<PendingIngestClient | null>(null)
  const [ingestUploadProposal, setIngestUploadProposal] = useState<IngestUploadProposal | null>(null)
  const [isParsingPlan, setIsParsingPlan] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [position, setPosition] = useState({ x: 0, y: 0 })
  const [dragState, setDragState] = useState<{ offsetX: number; offsetY: number } | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isFileDragOver, setIsFileDragOver] = useState(false)
  const dragMovedRef = useRef(false)
  const [panelSize, setPanelSize] = useState<PanelSize>(() => readStoredPanelSize())
  const [calcOpen, setCalcOpen] = useState(() => readStoredCalcOpen())
  const [scenarioOpen, setScenarioOpen] = useState(false)
  const [recentOpen, setRecentOpen] = useState(false)
  const [savedLoading, setSavedLoading] = useState(false)
  const [resizeState, setResizeState] = useState<{
    startX: number
    startY: number
    startW: number
    startH: number
  } | null>(null)

  const appendAssistantNote = useCallback(
    (content: string) =>
      setMessages((prev) => [...prev, { role: "assistant", content, createdAt: Date.now() }]),
    []
  )

  /** A fresh conversation, or a saved one (Q796-797): its id, messages and taint come with it. */
  const startConversation = useCallback(
    (saved?: { id: string; messages: ChatUiMessage[]; tainted: boolean; taintMarker: string | null }) => {
      conversationIdRef.current = saved?.id ?? newConversationId()
      taintMarkerRef.current = saved?.taintMarker ?? null
      previewTokensRef.current = null
      conversationTaintedRef.current = saved?.tainted ?? false
      pendingParsedPlanRef.current = null
      pendingIngestRef.current = null
      setMessages(saved?.messages ?? [])
      setInput("")
      setError(null)
      setPendingParsedPlan(null)
      setPendingIngest(null)
      setIngestUploadProposal(null)
    },
    [],
  )

  // Leaving /tasks starts a fresh conversation (F14 c): nothing read on /tasks,
  // including captured text, carries to a page with write tools.
  useEffect(() => {
    const previous = previousRouteRef.current
    previousRouteRef.current = routePath
    if (!shouldResetConversationOnRouteChange(previous, routePath)) return
    startConversation()
  }, [routePath, startConversation])

  /** Q798: open a saved chat here. A chat last used on /tasks opens only on /tasks (F14 c). */
  const openSavedChat = useCallback(
    async (id: string) => {
      if (isSending || savedLoading) return
      setRecentOpen(false)
      setSavedLoading(true)
      try {
        const res = await fetch(`/api/ava/chats/${encodeURIComponent(id)}`, { cache: "no-store" })
        const body = (await res.json().catch(() => ({}))) as {
          chat?: { route: string | null; tainted: boolean; messages: unknown }
          taintMarker?: string
          error?: string
        }
        if (!res.ok || !body.chat) throw new Error(body.error || "That chat could not be loaded.")
        // The page now, not when clicked: the person may have left /tasks while this loaded.
        if (shouldResetConversationOnRouteChange(body.chat.route, previousRouteRef.current)) {
          appendAssistantNote("That chat was on Tasks, so it opens there only. Go to Tasks to carry on with it.")
          return
        }
        const tainted = body.chat.tainted === true
        startConversation({
          id,
          tainted,
          taintMarker: typeof body.taintMarker === "string" ? body.taintMarker : null,
          messages: coerceSavedMessages(body.chat.messages).map((m) =>
            m.role === "assistant" && tainted ? { role: m.role, content: m.text, linksAsText: true } : { role: m.role, content: m.text },
          ),
        })
      } catch (e) {
        appendAssistantNote(e instanceof Error ? e.message : "That chat could not be loaded.")
      } finally {
        setSavedLoading(false)
      }
    },
    [appendAssistantNote, isSending, savedLoading, startConversation],
  )

  const toggle = useCallback(() => setIsOpen((v) => !v), [])

  // Docked to the right edge, opened from the header or the palette; open state remembered.
  // shortcut: the ava_panel switch is retired, so the floating layout below is dead code (C-722).
  const docked = true
  useEffect(() => {
    if (!docked) return
    try {
      if (localStorage.getItem(PANEL_OPEN_KEY) === "1") setIsOpen(true)
    } catch {}
    return subscribeAvaPanelToggle(() => {
      setIsCollapsed(false)
      setIsOpen((v) => !v)
    })
  }, [docked])
  useEffect(() => {
    if (!docked) return
    try {
      localStorage.setItem(PANEL_OPEN_KEY, isOpen ? "1" : "0")
    } catch {}
  }, [docked, isOpen])

  const sendMessageRef = useRef<(overrideText?: string, baseMessages?: ChatUiMessage[]) => Promise<void>>(
    async () => {},
  )

  useEffect(() => {
    return subscribeAvaChatOpen(({ message }) => {
      setIsOpen(true)
      setIsCollapsed(false)
      setError(null)
      // Defer one tick so open/collapse paint before the send (and so getPageContext
      // sees the current route after rapid navigation).
      queueMicrotask(() => {
        void sendMessageRef.current(message)
      })
    })
  }, [])

  const startDrag = useCallback(
    (event: React.MouseEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      dragMovedRef.current = false
      setDragState({ offsetX: event.clientX - position.x, offsetY: event.clientY - position.y })
    },
    [position.x, position.y]
  )

  const handleToggleClick = useCallback(() => {
    if (dragMovedRef.current || isDragging) {
      dragMovedRef.current = false
      return
    }
    toggle()
  }, [isDragging, toggle])

  useEffect(() => {
    if (!dragState) return

    const handleMouseMove = (event: MouseEvent) => {
      dragMovedRef.current = true
      setIsDragging(true)
      setPosition({
        x: event.clientX - dragState.offsetX,
        y: event.clientY - dragState.offsetY,
      })
    }

    const handleMouseUp = () => {
      setDragState(null)
      requestAnimationFrame(() => setIsDragging(false))
    }

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)

    return () => {
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
    }
  }, [dragState])

  const startResize = useCallback(
    (event: React.MouseEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      setResizeState({
        startX: event.clientX,
        startY: event.clientY,
        startW: panelSize.w,
        startH: panelSize.h,
      })
    },
    [panelSize.h, panelSize.w],
  )

  useEffect(() => {
    if (!resizeState) return

    const handleMouseMove = (event: MouseEvent) => {
      const next = clampPanelSize({
        w: resizeState.startW + (resizeState.startX - event.clientX),
        h: resizeState.startH + (resizeState.startY - event.clientY),
      })
      setPanelSize(next)
    }

    const handleMouseUp = () => {
      setPanelSize((current) => {
        const clamped = clampPanelSize(current)
        persistPanelSize(clamped)
        return clamped
      })
      setResizeState(null)
    }

    window.addEventListener("mousemove", handleMouseMove)
    window.addEventListener("mouseup", handleMouseUp)

    return () => {
      window.removeEventListener("mousemove", handleMouseMove)
      window.removeEventListener("mouseup", handleMouseUp)
    }
  }, [resizeState])

  const applySizePreset = useCallback((key: SizePresetKey) => {
    const next =
      key === "max" ? clampPanelSize(resolveMaxPreset()) : clampPanelSize(SIZE_PRESETS[key])
    setPanelSize(next)
    persistPanelSize(next)
  }, [])

  async function sendMessage(overrideText?: string, baseMessages?: ChatUiMessage[]) {
    const text = (overrideText ?? input).trim()
    if (!text || savedLoading) return
    if (ingestUploadProposal) setIngestUploadProposal(null)
    setIsSending(true)
    setError(null)
    const starting = baseMessages ?? messages
    const updatedMessages: ChatUiMessage[] = [
      ...starting,
      { role: "user", content: text, createdAt: Date.now() },
    ]
    setMessages(updatedMessages)
    setInput("")

    // Pinned at send time: a reset while the page context loads must not
    // send the old history under the new conversation (F14 L4).
    const sentConversationId = conversationIdRef.current
    const sentTaintMarker = taintMarkerRef.current
    const sentPreviewTokens = previewTokensRef.current
    previewTokensRef.current = null
    // A request with no route gets read tools only (F14 L1): always name one.
    const sentRoute =
      routePath || (typeof window !== "undefined" ? window.location.pathname : undefined)
    try {
      const resolvedPageContext =
        typeof getPageContext === "function" ? await getPageContext() : pageContext

      const currentLineItems = await collectCurrentLineItemsFromBridge()
      const planLines = collectPlanLinesFromBridge()
      const planCampaign = collectPlanCampaignFromBridge()
      // Q777: a plan page with no digital lines yet still says so, so Ava can add the first ones.
      const onPlanPage = typeof getAssistantContext()?.actions?.getPlanLines === "function"

      // The chat was reset (route left /tasks) while the page context loaded: send nothing.
      if (conversationIdRef.current !== sentConversationId) return

      const payload = {
        messages: toApiMessages(updatedMessages),
        pageContext: resolvedPageContext,
        mode,
        ...(sentRoute ? { route: sentRoute } : {}),
        conversationId: sentConversationId,
        ...(sentTaintMarker ? { taintMarker: sentTaintMarker } : {}),
        ...(sentPreviewTokens ? { previewTokens: sentPreviewTokens } : {}),
        ...(pendingParsedPlanRef.current
          ? {
              pendingParsedPlan: {
                channel: pendingParsedPlanRef.current.channel,
                mapped: pendingParsedPlanRef.current.mapped,
                fileName: pendingParsedPlanRef.current.fileName,
              },
            }
          : {}),
        ...(pendingIngestRef.current
          ? {
              pendingIngest: buildPendingIngestPayload({
                stageId: pendingIngestRef.current.stageId,
                fileName: pendingIngestRef.current.fileName,
                summary: pendingIngestRef.current.summary,
              }),
            }
          : {}),
        ...(currentLineItems ? { currentLineItems } : {}),
        ...(planLines ? { planLines } : onPlanPage ? { planLines: [] } : {}),
        ...(planCampaign ? { planCampaign } : {}),
      }

      const stop = new AbortController()
      stopRef.current = stop
      const response = await fetch("/api/chat-v2", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // stream: tool steps arrive as they run.
        body: JSON.stringify({ ...payload, stream: true }),
        signal: stop.signal,
      })

      const turn = await readChatTurn(
        response,
        (name) => setToolStep(toolStepLabel(name)),
        (delta) => {
          if (conversationIdRef.current !== sentConversationId) return
          setDraftReply((prev) => (delta === null ? "" : prev + delta))
        },
      )
      // The chat route's JSON body; its fields are read defensively below.
      const data = turn.data as any
      // The chat was reset (route left /tasks) while this turn ran: drop it.
      if (conversationIdRef.current !== sentConversationId) return
      if (!turn.ok) {
        if (turn.status === 403) {
          throw new Error(data?.error || "AVA is available to Admin users only.")
        }
        throw new Error(data?.error || "Chat failed")
      }

      previewTokensRef.current =
        data?.previewTokens && typeof data.previewTokens === "object" ? (data.previewTokens as Record<string, string>) : null
      if (typeof data?.meta?.taintMarker === "string" && data.meta.taintMarker) {
        taintMarkerRef.current = data.meta.taintMarker
      }
      if (
        data?.meta?.tainted === true ||
        taintMarkerRef.current ||
        historyHasTaintNotice([{ role: "assistant", content: data?.replyText }])
      ) {
        conversationTaintedRef.current = true
      }
      // Captured text in this chat: the reply never drives the page (F14 M2).
      const bridgeWritesAllowed = !conversationTaintedRef.current
      const parsedReply = coerceModelChatReply(data)
      const nextPending = applyIngestStageMissingMeta(
        pendingIngestRef.current,
        data?.meta,
      )
      if (nextPending !== pendingIngestRef.current) {
        pendingIngestRef.current = nextPending
        setPendingIngest(nextPending)
      }
      // Append a new assistant message (never mutate an earlier card in-session).
      const assistantMessage: ChatUiMessage = {
        role: "assistant",
        content: parsedReply.replyText,
        createdAt: Date.now(),
        ...(bridgeWritesAllowed ? {} : { linksAsText: true }),
        ...(parsedReply.attachments?.length ? { attachments: parsedReply.attachments } : {}),
        ...(parsedReply.questions?.length ? { questions: parsedReply.questions } : {}),
        // The server sends none for a tainted turn; the client checks too.
        // Q82: a brain save's card may show in a locked chat; it writes nothing until the Save press.
        ...((bridgeWritesAllowed || data?.actionProposal?.action === "client_brain_save") && data?.actionProposal?.token
          ? { actionProposal: data.actionProposal as AvaActionProposal, actionState: "open" as const }
          : {}),
        ...(bridgeWritesAllowed && data?.planOutline && Array.isArray(data.planOutline.lines)
          ? { planOutline: data.planOutline as AvaPlanOutline, actionState: "open" as const }
          : {}),
        ...(bridgeWritesAllowed && data?.planEdits && Array.isArray(data.planEdits.changes) && data.planEdits.changes.length
          ? {
              // The card's 30 minutes run on this browser's clock, from when it arrived.
              planEdits: { ...(data.planEdits as AvaPlanEdits), createdAt: Date.now() },
              lineItemsRoute: sentRoute,
              actionState: "open" as const,
            }
          : {}),
        ...(bridgeWritesAllowed && parsedReply.lineItemsLoad?.items?.length
          ? { lineItemsLoad: parsedReply.lineItemsLoad, lineItemsRoute: sentRoute, actionState: "open" as const }
          : {}),
      }
      setMessages((prev) => [...prev, assistantMessage])

      const didApplyPatch = bridgeWritesAllowed && await maybeApplyPatch({
        patch: parsedReply.patch,
        pageContext: resolvedPageContext,
        saveSelectorProp: saveSelector,
        appendAssistantNote,
      })

      // C-504: lines wait on the card's Load press (loadFromCard), never on the model's confirm alone.
      const didApplyLines = Boolean(assistantMessage.lineItemsLoad)

      // No free-form actions: a reply never names a page action to run (M4).
    } catch (err) {
      if (conversationIdRef.current !== sentConversationId) return
      if (err instanceof DOMException && err.name === "AbortError") {
        appendAssistantNote("Stopped. A step that was already running may have finished, so check the page.")
        return
      }
      const message = err instanceof Error ? err.message : "Couldn't send message"
      setError(message)
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `Sorry, something went wrong: ${message}`,
          createdAt: Date.now(),
        },
      ])
    } finally {
      stopRef.current = null
      setToolStep(null)
      setDraftReply("")
      setIsSending(false)
    }
  }

  function confirmQuestion(messageIdx: number, questionId: string, answerText: string) {
    const trimmed = answerText.trim()
    if (!trimmed || isSending) return
    const lockedMessages = messages.map((msg, idx) => {
      if (idx !== messageIdx || !msg.questions?.length) return msg
      return {
        ...msg,
        questions: lockChatQuestionAnswer(msg.questions, questionId, trimmed),
      }
    })
    setMessages(lockedMessages)
    void sendMessage(trimmed, lockedMessages)
  }

  sendMessageRef.current = sendMessage

  function setActionState(messageIdx: number, state: ChatActionState) {
    setMessages((prev) => prev.map((m, i) => (i === messageIdx ? { ...m, actionState: state } : m)))
  }

  // R7: the person's Fill form press sets the create form through the page's own setters.
  const fillingRef = useRef(false)
  async function fillFromOutline(messageIdx: number) {
    const outline = messages[messageIdx]?.planOutline
    // A ref, not state: a double click must not fill twice before the re-render.
    if (!outline || messages[messageIdx]?.actionState !== "open" || fillingRef.current) return
    const apply = getAssistantContext()?.actions?.applyPlanOutline
    if (typeof apply !== "function") {
      appendAssistantNote("Open Create a media plan to fill the form from this outline.")
      return
    }
    fillingRef.current = true
    setActionState(messageIdx, "working")
    try {
      appendAssistantNote(await apply(outline))
      setActionState(messageIdx, "done")
    } catch (error) {
      setActionState(messageIdx, "open")
      appendAssistantNote(`I couldn't fill the form: ${error instanceof Error ? error.message : "unknown error"}`)
    } finally {
      fillingRef.current = false
    }
  }

  // C-504: the person's Load press puts the lines on the form; nothing is saved.
  async function loadFromCard(messageIdx: number) {
    const msg = messages[messageIdx]
    const load = msg?.lineItemsLoad
    if (!load || msg.actionState !== "open" || fillingRef.current) return
    const here = routePath || (typeof window !== "undefined" ? window.location.pathname : undefined)
    if (msg.lineItemsRoute && msg.lineItemsRoute !== here) {
      appendAssistantNote("These lines were made for another page. Go back to that plan to load them, or ask me again here.")
      return
    }
    fillingRef.current = true
    setActionState(messageIdx, "working")
    try {
      if (await maybeApplyLineItemsLoad({ load, appendAssistantNote })) {
        pendingParsedPlanRef.current = null
        setPendingParsedPlan(null)
        setActionState(messageIdx, "done")
      } else {
        setActionState(messageIdx, "open")
      }
    } finally {
      fillingRef.current = false
    }
  }

  // Q85: the person's Apply press changes the form's lines on the page the card was made for. Nothing is saved.
  function applyPlanEditsFromCard(messageIdx: number) {
    const msg = messages[messageIdx]
    const edits = msg?.planEdits
    if (!edits || msg.actionState !== "open" || fillingRef.current) return
    const here = routePath || (typeof window !== "undefined" ? window.location.pathname : undefined)
    const apply = getAssistantContext()?.actions?.applyPlanEdits
    if ((msg.lineItemsRoute && msg.lineItemsRoute !== here) || typeof apply !== "function") {
      appendAssistantNote("These edits were made for another page. Go back to that plan to apply them, or ask me again here.")
      return
    }
    fillingRef.current = true
    setActionState(messageIdx, "working")
    Promise.resolve()
      .then(() => apply(edits))
      .then((note) => {
        setActionState(messageIdx, "done")
        appendAssistantNote(note)
      })
      .catch((error: unknown) => {
        setActionState(messageIdx, "open")
        appendAssistantNote(`I couldn't apply the edits: ${error instanceof Error ? error.message : "unknown error"}`)
      })
      .finally(() => {
        fillingRef.current = false
      })
  }

  // R4: the person's Create press is the confirm; the app writes and logs it.
  async function confirmAction(messageIdx: number) {
    const proposal = messages[messageIdx]?.actionProposal
    if (!proposal || messages[messageIdx]?.actionState !== "open") return
    setActionState(messageIdx, "working")
    try {
      const res = await fetch("/api/ava/actions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: proposal.token }),
      })
      const body = (await res.json().catch(() => ({}))) as { taskId?: number; href?: string; error?: string; message?: string }
      if (res.ok) {
        setActionState(messageIdx, "done")
        appendAssistantNote(
          proposal.action === "m365_mail_draft"
            ? body.href
              ? `Draft saved in Outlook: [${proposal.summary.subject}](${body.href}). Send it from Outlook.`
              : "Draft saved in your Outlook Drafts. Send it from Outlook."
            : proposal.action === "client_brain_save"
              ? `Brain saved for ${proposal.summary.clientName}.`
              : `Task created: [${proposal.summary.title}](${body.href ?? "/tasks"})`,
        )
        return
      }
      setActionState(messageIdx, body.error === "already_done" ? "done" : res.status === 409 ? "dismissed" : "open")
      appendAssistantNote(body.message ?? "That didn't go through. Try again.")
    } catch {
      setActionState(messageIdx, "open")
      appendAssistantNote("That didn't go through. Try again.")
    }
  }

  async function handlePlanFileSelected(file: File | null) {
    if (!file || isSending || isParsingPlan) return
    const lower = file.name.toLowerCase()
    // A PDF is read on the server only where ava_plan_drafts is on; otherwise the route says so.
    if (!lower.endsWith(".xlsx") && !lower.endsWith(".xls") && !lower.endsWith(".pdf")) {
      setError("That file isn't .xlsx, .xls or .pdf. Attach a publisher schedule.")
      return
    }
    setIsParsingPlan(true)
    setError(null)
    setIsOpen(true)
    setIsCollapsed(false)
    try {
      const formData = new FormData()
      formData.append("file", file)
      const mbaNumber = pageContextMbaNumber(pageContext)
      if (mbaNumber) {
        formData.append("mbaNumber", mbaNumber)
      }
      const response = await fetch("/api/admin/ingest/review", {
        method: "POST",
        body: formData,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(
          typeof data?.error === "string" ? data.error : "The schedule review didn't complete.",
        )
      }
      const stageId = typeof data?.stageId === "string" ? data.stageId.trim() : ""
      if (!stageId || !data?.review) {
        throw new Error("The schedule didn't come back in a usable form. Attach it again.")
      }
      writeIngestStageToSession(stageId, {
        review: data.review,
        fileName: file.name,
      })
      const pending = buildPendingIngestPayload({
        stageId,
        fileName: file.name,
        summary: data.summary ?? undefined,
      })
      pendingIngestRef.current = pending
      setPendingIngest(pending)
      const prompt = buildIngestProposalPrompt({
        fileName: file.name,
        summary: pending.summary,
      })
      setIngestUploadProposal({ fileName: file.name, ...prompt })
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "The review didn't complete. Attach the file again."
      setError(message)
      appendAssistantNote(message)
    } finally {
      setIsParsingPlan(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const starterChips =
    pageStarterChips(routePath) ?? STARTER_CHIPS[mode] ?? STARTER_CHIPS.general

  return (
    <div
      data-ask-ava=""
      className={cn(docked ? "fixed inset-y-0 right-0 z-assistant flex" : "fixed bottom-6 right-6 z-assistant", className)}
      style={docked ? undefined : { transform: `translate(${position.x}px, ${position.y}px)` }}
    >
      {!isOpen && !docked && (
        <Button
          onMouseDown={startDrag}
          onClick={handleToggleClick}
          className={cn(
            "rounded-full shadow-lg cursor-grab active:cursor-grabbing",
            isDragging && "cursor-grabbing"
          )}
          size="lg"
          variant="default"
        >
          Ask Ava
        </Button>
      )}

      {isOpen && (
        <div
          className={cn(
            "relative flex min-w-0 flex-col border border-border bg-card shadow-2xl",
            docked ? "h-full rounded-none border-y-0 border-r-0" : "mt-3 rounded-xl",
            isCollapsed && !docked ? "w-80" : undefined,
          )}
          style={
            docked
              ? { width: `min(${panelSize.w}px, 100vw)` }
              : isCollapsed
                ? undefined
                : { width: panelSize.w, height: panelSize.h }
          }
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return
            e.preventDefault()
            e.dataTransfer.dropEffect = "copy"
            setIsFileDragOver(true)
          }}
          onDragLeave={(e) => {
            const next = e.relatedTarget
            if (next instanceof Node && e.currentTarget.contains(next)) return
            setIsFileDragOver(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setIsFileDragOver(false)
            const dropped = e.dataTransfer.files?.[0] ?? null
            void handlePlanFileSelected(dropped)
          }}
        >
          {!isCollapsed && !docked && (
            <button
              type="button"
              aria-label="Resize Ava chat"
              title="Drag to resize"
              className="absolute left-0 top-0 z-10 flex h-4 w-4 cursor-nwse-resize items-center justify-center rounded-tl-xl text-muted-foreground/50 hover:text-muted-foreground"
              onMouseDown={startResize}
            >
              <span
                className="pointer-events-none block h-2.5 w-2.5 border-l-2 border-t-2 border-current opacity-70"
                aria-hidden
              />
            </button>
          )}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
            <div
              className={cn(
                !docked && "cursor-grab select-none",
                isDragging && "cursor-grabbing"
              )}
              onMouseDown={docked ? undefined : startDrag}
            >
              <p className="text-sm font-semibold text-foreground">Ava</p>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs text-muted-foreground">Ask about this page, plans, or delivery</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {!isCollapsed && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={isSending || savedLoading}
                    onClick={() => {
                      setRecentOpen(false)
                      startConversation()
                    }}
                    aria-label="New chat"
                    title="New chat"
                  >
                    <MessageSquarePlus className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setRecentOpen((v) => !v)}
                    aria-label="Recent chats"
                    aria-pressed={recentOpen}
                    title="Recent chats"
                  >
                    <History className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      setCalcOpen((v) => {
                        const next = !v
                        persistCalcOpen(next)
                        if (next) setScenarioOpen(false)
                        return next
                      })
                    }
                    aria-label="Calculator"
                    aria-pressed={calcOpen}
                    title="Calculator"
                  >
                    <Calculator className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      setScenarioOpen((v) => {
                        const next = !v
                        if (next) {
                          setCalcOpen(false)
                          persistCalcOpen(false)
                        }
                        return next
                      })
                    }
                    aria-label="Scenario"
                    aria-pressed={scenarioOpen}
                    title="Scenario"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => applySizePreset("compact")}
                    aria-label="Compact size"
                    title="Compact"
                  >
                    <PanelBottomClose className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => applySizePreset("large")}
                    aria-label="Large size"
                    title="Large"
                  >
                    <PanelBottom className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => applySizePreset("max")}
                    aria-label="Max size"
                    title="Max"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </Button>
                </>
              )}
              {!docked && <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setIsCollapsed((v) => !v)}
                aria-label={isCollapsed ? "Expand Ava chat" : "Collapse Ava chat"}
                title={isCollapsed ? "Expand" : "Collapse"}
              >
                {isCollapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setIsOpen(false)}
                aria-label="Close Ava chat"
                title="Close"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {!isCollapsed && recentOpen ? (
            <AvaRecentChats
              here={{ mbaNumber: pageContextMbaNumber(pageContext) ?? null, clientName: typeof pageContext?.entities?.clientName === "string" ? pageContext.entities.clientName : null }}
              currentId={conversationIdRef.current}
              onOpen={(id) => void openSavedChat(id)}
            />
          ) : null}

          {!isCollapsed && calcOpen ? (
            <AvaMediaMathPanel
              onPrefillComposer={(text) => {
                setInput((prev) => (prev ? `${prev} ${text}` : text))
              }}
            />
          ) : null}

          {!isCollapsed && scenarioOpen ? (
            <ScenarioPlannerDrawer
              mba={pageContextMbaNumber(pageContext)}
              onDraftNote={(message) => {
                void sendMessageRef.current(message)
              }}
            />
          ) : null}

          {!isCollapsed && messages.length === 0 && (
            <div className="flex shrink-0 flex-col gap-2 border-b border-border bg-muted/50 px-3 py-3">
              <p className="text-sm text-muted-foreground">{"G'day — what are we working on?"}</p>
              <div className="flex flex-col gap-2">
                {starterChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isSending}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={() => void sendMessage(chip)}
                    className="interactive-tint rounded-input border border-border bg-background px-3 py-2 text-left text-sm text-foreground transition-colors hover:bg-table-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isCollapsed && (
            <div
              className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto bg-muted/50 px-3 py-3"
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-label="Ava conversation"
            >
              {messages.map((msg, idx) => (
                <div key={idx} className="flex min-w-0 flex-col gap-1">
                  {shouldShowTurnSeparator(messages, idx) ? (
                    <p className="py-1 text-center text-[11px] text-muted-foreground">
                      {msg.createdAt ? formatTurnStamp(msg.createdAt) : "Earlier"}
                    </p>
                  ) : null}
                  {msg.role === "user" ? (
                    <ChatUserMessage content={displayMiAnswerText(msg.content)} />
                  ) : (
                    <ChatAssistantTurn
                      markdown={msg.content}
                      linksAsText={msg.linksAsText === true}
                      questionsSlot={
                        msg.questions?.length
                          ? msg.questions.map((question) => (
                              <ChatQuestionCard
                                key={`${idx}-${question.id}`}
                                question={question}
                                disabled={isSending}
                                onConfirm={(answerText) =>
                                  confirmQuestion(idx, question.id, answerText)
                                }
                              />
                            ))
                          : undefined
                      }
                      actionSlot={
                        msg.planOutline && msg.actionState ? (
                          <PlanOutlineCard
                            outline={msg.planOutline}
                            state={msg.actionState}
                            onFill={() => void fillFromOutline(idx)}
                            onDismiss={() => setActionState(idx, "dismissed")}
                          />
                        ) : msg.planEdits && msg.actionState ? (
                          <PlanEditCard
                            edits={msg.planEdits}
                            state={msg.actionState}
                            onApply={() => applyPlanEditsFromCard(idx)}
                            onDismiss={() => setActionState(idx, "dismissed")}
                          />
                        ) : msg.lineItemsLoad && msg.actionState ? (
                          <LineLoadCard
                            load={msg.lineItemsLoad}
                            state={msg.actionState}
                            onLoad={() => void loadFromCard(idx)}
                            onDismiss={() => {
                              pendingParsedPlanRef.current = null
                              setPendingParsedPlan(null)
                              setActionState(idx, "dismissed")
                            }}
                          />
                        ) : msg.actionProposal && msg.actionState ? (
                          <ChatActionCard
                            proposal={msg.actionProposal}
                            state={msg.actionState}
                            onCreate={() => void confirmAction(idx)}
                            onDismiss={() => setActionState(idx, "dismissed")}
                          />
                        ) : undefined
                      }
                      filesSlot={
                        msg.attachments?.length
                          ? msg.attachments.map((attachment, attachmentIdx) => (
                              <ChatFileCard
                                key={`${idx}-${attachment.fileName}-${attachmentIdx}`}
                                attachment={attachment}
                              />
                            ))
                          : undefined
                      }
                    />
                  )}
                </div>
              ))}

              {isSending && draftReply && <ChatAssistantTurn markdown={draftReply} />}
              {isSending && (
                <div className="flex items-center justify-between gap-2">
                  <ChatThinkingIndicator label={toolStep ?? undefined} />
                  <Button type="button" size="sm" variant="ghost" onClick={() => stopRef.current?.abort()}>
                    Stop
                  </Button>
                </div>
              )}
              {ingestUploadProposal ? (
                <div className="mr-auto flex w-full min-w-0 max-w-full flex-col gap-3 rounded-lg border border-border bg-card px-3 py-3 shadow-e1">
                  <p className="text-sm text-foreground">{ingestUploadProposal.text}</p>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isSending || isParsingPlan || savedLoading}
                      onClick={() => setIngestUploadProposal(null)}
                    >
                      {ingestUploadProposal.dismissLabel}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSending || isParsingPlan || savedLoading}
                      onClick={() => {
                        const fileName = ingestUploadProposal.fileName
                        setIngestUploadProposal(null)
                        void sendMessage(buildIngestUploadUserMessage(fileName))
                      }}
                    >
                      {ingestUploadProposal.confirmLabel}
                    </Button>
                  </div>
                </div>
              ) : null}
              {error && <p className="text-xs text-destructive">{error}</p>}
            </div>
          )}

          <div className="flex shrink-0 flex-col gap-2 border-t px-3 py-3">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf"
                className="hidden"
                onChange={(e) => {
                  void handlePlanFileSelected(e.target.files?.[0] ?? null)
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={isSending || isParsingPlan || savedLoading}
                aria-label="Attach publisher schedule"
                title="Attach publisher schedule (.xlsx)"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
              <span className="shrink-0 whitespace-nowrap text-[11px] text-foreground/70">
                or drop a file here
              </span>
              <Input
                className="min-w-0 flex-1"
                placeholder={
                  pendingIngest?.missing
                    ? "Attach the file again…"
                    : pendingIngest
                    ? "Confirm in chat to accept…"
                    : pendingParsedPlan
                      ? "Confirm to load lines into the form…"
                      : "Ask a question or drop an xlsx"
                }
                value={input}
                onChange={(e) => {
                  if (ingestUploadProposal) setIngestUploadProposal(null)
                  setInput(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault()
                    void sendMessage()
                  }
                }}
              />
              <Button
                onClick={() => void sendMessage()}
                disabled={isSending || isParsingPlan || savedLoading}
              >
                {isParsingPlan ? "Reviewing…" : "Send"}
              </Button>
            </div>
            {pendingIngest ? (
              pendingIngest.missing ||
              pendingIngest.summary?.source_file_retained === false ? (
                <button
                  type="button"
                  className="text-left text-xs text-muted-foreground underline underline-offset-2"
                  onClick={() => fileInputRef.current?.click()}
                >
                  {pendingIngestChipCopy({
                    ...pendingIngest,
                    sourceFileRetained:
                      pendingIngest.summary?.source_file_retained,
                  }).text}
                </button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Schedule ready
                  {pendingIngest.fileName ? ` · ${pendingIngest.fileName}` : ""}
                  {pendingIngest.summary?.line_item_count ? (
                    <>
                      {" "}
                      ·{" "}
                      <a
                        className="underline underline-offset-2"
                        href={ingestParseReviewPath(
                          pendingIngest.stageId,
                          pageContextMbaNumber(pageContext) ?? "create",
                        )}
                      >
                        Review {pendingIngest.summary.line_item_count} lines
                      </a>
                    </>
                  ) : pendingIngest.summary?.full_review_path ? (
                    <>
                      {" "}
                      ·{" "}
                      <a
                        className="underline underline-offset-2"
                        href={pendingIngest.summary.full_review_path}
                      >
                        Review lines
                      </a>
                    </>
                  ) : null}
                  . Confirm in chat to accept.
                </p>
              )
            ) : null}
            {pendingParsedPlan ? (
              <p className="text-xs text-muted-foreground">
                Pending {pendingParsedPlan.channel} parse
                {pendingParsedPlan.fileName
                  ? ` · ${pendingParsedPlan.fileName}`
                  : ""}
                . Confirm in chat to load into the form.
              </p>
            ) : null}
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
          {isFileDragOver ? (
            <div
              className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/10"
              aria-hidden
            >
              <p className="px-4 text-center text-sm font-medium text-foreground">
                Drop an .xlsx or .pdf schedule to review.
              </p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

function coerceModelChatReply(data: any): ModelChatReply {
  // Preferred: server response already contains { replyText, patch }.
  if (data && typeof data === "object" && !Array.isArray(data) && typeof data.replyText === "string") {
    return {
      replyText: data.replyText,
      patch: isFormPatch(data.patch) ? data.patch : null,
      lineItemsLoad: isLineItemsLoad(data.lineItemsLoad) ? data.lineItemsLoad : null,
      attachments: coerceChatFileAttachments(data.attachments),
      questions: coerceChatInterviewQuestions(data.questions),
    }
  }

  // Fallback: older server/client paths may return a raw model string in `reply`.
  if (data && typeof data === "object" && typeof data.reply === "string") {
    try {
      const parsed = JSON.parse(stripJsonFences(data.reply))
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && typeof parsed.replyText === "string") {
        return {
          replyText: parsed.replyText,
          patch: isFormPatch(parsed.patch) ? parsed.patch : null,
          lineItemsLoad: isLineItemsLoad(parsed.lineItemsLoad) ? parsed.lineItemsLoad : null,
          attachments: coerceChatFileAttachments(parsed.attachments),
          questions: coerceChatInterviewQuestions(parsed.questions),
        }
      }
    } catch {
      // ignore
    }
  }

  throw new Error("Sorry — I couldn’t understand that response. Please try again.")
}

function isLineItemsLoad(value: unknown): value is CapturedLineItemsLoad {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const v = value as Record<string, unknown>
  if (v.channel !== "radio" && v.channel !== "ooh") return false
  if (!Array.isArray(v.items)) return false
  return true
}

/** Q778: the plan's campaign dates for propose_plan_edits (create and edit pages only). */
function collectPlanCampaignFromBridge(): { start: string; end: string } | null {
  const getPlanCampaign = getAssistantContext()?.actions?.getPlanCampaign
  if (typeof getPlanCampaign !== "function") return null
  try {
    return getPlanCampaign()
  } catch {
    return null
  }
}

/** Q85: the plan's digital lines for propose_plan_edits (create and edit pages only). */
function collectPlanLinesFromBridge(): PlanEditLine[] | null {
  const getPlanLines = getAssistantContext()?.actions?.getPlanLines
  if (typeof getPlanLines !== "function") return null
  try {
    const lines = getPlanLines()
    return Array.isArray(lines) && lines.length > 0 ? lines : null
  } catch {
    return null
  }
}

async function collectCurrentLineItemsFromBridge(): Promise<{
  radio?: Record<string, unknown>[]
  ooh?: Record<string, unknown>[]
} | null> {
  const getLineItems = getAssistantContext()?.actions?.getLineItems
  if (typeof getLineItems !== "function") return null
  try {
    const [radioRes, oohRes] = await Promise.all([
      getLineItems({ channel: "radio" }),
      getLineItems({ channel: "ooh" }),
    ])
    const radio = Array.isArray(radioRes?.items) ? radioRes.items : undefined
    const ooh = Array.isArray(oohRes?.items) ? oohRes.items : undefined
    if (!radio && !ooh) return null
    return {
      ...(radio ? { radio } : {}),
      ...(ooh ? { ooh } : {}),
    }
  } catch {
    return null
  }
}

async function maybeApplyLineItemsLoad({
  load,
  appendAssistantNote,
}: {
  load: CapturedLineItemsLoad | null
  appendAssistantNote: (content: string) => void
}): Promise<boolean> {
  // True only when the lines reached the form.
  if (!load?.items?.length) return false
  const ctx = getAssistantContext()
  const setLineItems = ctx?.actions?.setLineItems
  if (typeof setLineItems !== "function") {
    appendAssistantNote(
      "Parsed lines are ready, but this page has not registered setLineItems yet. Open create/edit media plan and try again.",
    )
    return false
  }
  try {
    const note = await setLineItems({
      channel: load.channel,
      items: load.items,
      replace: load.replace !== false,
      ingestStageId: load.ingestStageId,
    })
    if (typeof note === "string" && note.trim()) {
      appendAssistantNote(note)
    } else {
      appendAssistantNote(
        `Loaded ${load.items.length} ${load.channel} line item(s) into the form for review.`,
      )
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong. Try again."
    appendAssistantNote(`Could not load line items into the form: ${message}`)
    return false
  }
  return true
}

function stripJsonFences(raw: string) {
  return raw.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim()
}

function isFormPatch(patch: unknown): patch is FormPatch {
  if (patch === null) return true as any
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return false
  const updates = (patch as any).updates
  if (!Array.isArray(updates)) return false
  for (const u of updates) {
    if (!u || typeof u !== "object") return false
    if (typeof (u as any).fieldId !== "string") return false
  }
  return true
}

async function maybeApplyPatch({
  patch,
  pageContext,
  saveSelectorProp,
  appendAssistantNote,
}: {
  patch: FormPatch | null
  pageContext: PageContext | undefined
  saveSelectorProp: string | undefined
  appendAssistantNote: (content: string) => void
}): Promise<boolean> {
  if (!patch?.updates?.length) return false

  const ctx = getAssistantContext()
  const actions = ctx?.actions
  const setField = actions?.setField
  if (typeof setField !== "function") {
    appendAssistantNote("I have updates to apply, but this page hasn’t registered form edit handlers yet.")
    return true
  }

  for (const update of patch.updates) {
    try {
      await setField({ fieldId: update.fieldId, value: update.value })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong. Try again."
      appendAssistantNote(`Could not update ${update.fieldId}: ${message}`)
    }
  }

  const saveSelectorFromContext =
    pageContext && typeof (pageContext as any).saveSelector === "string" ? (pageContext as any).saveSelector : undefined
  const selectorToClick = saveSelectorProp || saveSelectorFromContext
  if (selectorToClick && typeof actions?.click === "function") {
    try {
      await actions.click({ selector: selectorToClick })
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong. Try again."
      appendAssistantNote(`Saved changes could not be clicked automatically: ${message}`)
    }
  }

  return true
}

