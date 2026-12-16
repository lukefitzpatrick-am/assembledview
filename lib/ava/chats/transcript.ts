/**
 * Saved Ava chats (Q794-798): what a saved chat holds. Pure, so the widget and
 * the server both use it. Text of each turn only: attachments, cards and
 * questions are display-only and never saved (as they are never sent back).
 */
export type SavedChatMessage = { role: "user" | "assistant"; text: string; at?: number }

/** Caps: a chat keeps its last 200 turns, each up to 20,000 characters. */
export const SAVED_CHAT_MAX_MESSAGES = 200
export const SAVED_CHAT_MAX_TEXT = 20_000
/** Q795: chats unused this long are deleted. */
export const SAVED_CHAT_KEEP_DAYS = 90

/** The text of one API message (a string, or text blocks). */
export function messageText(content: unknown): string {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .map((p) => (p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? String((p as { text?: unknown }).text ?? "") : ""))
    .filter(Boolean)
    .join("\n")
}

/** The turn's history plus the reply, as saved: user and assistant text only, capped, newest kept. */
export function savedTranscript(history: readonly { role?: unknown; content?: unknown }[], reply: string): SavedChatMessage[] {
  const out: SavedChatMessage[] = []
  for (const m of history) {
    if (m?.role !== "user" && m?.role !== "assistant") continue
    const text = messageText(m.content).trim()
    if (text) out.push({ role: m.role, text: text.slice(0, SAVED_CHAT_MAX_TEXT) })
  }
  if (reply.trim()) out.push({ role: "assistant", text: reply.trim().slice(0, SAVED_CHAT_MAX_TEXT) })
  return out.slice(-SAVED_CHAT_MAX_MESSAGES)
}

/** A chat's title: its first question, on one line, cut at 80 characters. */
export function savedChatTitle(messages: readonly SavedChatMessage[]): string {
  const first = messages.find((m) => m.role === "user")?.text ?? messages[0]?.text ?? "Chat"
  const line = first.replace(/\s+/g, " ").trim() || "Chat"
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line
}

/** Saved messages read back: anything that isn't a user or assistant text turn is dropped. */
export function coerceSavedMessages(raw: unknown): SavedChatMessage[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((m) => {
    const r = (m ?? {}) as Record<string, unknown>
    return (r.role === "user" || r.role === "assistant") && typeof r.text === "string" && r.text
      ? [{ role: r.role, text: r.text.slice(0, SAVED_CHAT_MAX_TEXT) }]
      : []
  })
}

/** Q798: the list order: chats from the plan or client on screen first, then newest. */
export function orderSavedChats<T extends { mbaNumber: string | null; clientName: string | null; updatedAt: string }>(
  chats: readonly T[],
  here: { mbaNumber?: string | null; clientName?: string | null },
): T[] {
  const rank = (c: T) =>
    here.mbaNumber && c.mbaNumber === here.mbaNumber
      ? 0
      : here.clientName && c.clientName && c.clientName.toLowerCase() === here.clientName.toLowerCase()
        ? 1
        : 2
  return [...chats].sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))
}
