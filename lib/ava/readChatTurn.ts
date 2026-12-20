/**
 * Reads one /api/chat-v2 response: plain JSON, or NDJSON tool steps then the
 * body (`ava_streaming`, lib/ava/streamTurn.ts). Browser and server safe.
 */
export async function readChatTurn(
  response: Response,
  onTool: (name: string) => void,
  /** Live reply text: a delta, or null to clear it. The returned body replaces it. */
  onText?: (delta: string | null) => void,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const type = response.headers?.get("content-type") ?? ""
  if (!type.includes("ndjson") || !response.body) {
    let data: unknown
    try {
      data = await response.json()
    } catch {
      throw new Error("Sorry, I couldn't understand that response. Please try again.")
    }
    return { ok: response.ok, status: response.status, data }
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffered = ""
  for (;;) {
    const { value, done } = await reader.read()
    buffered += value ?? ""
    const parts = buffered.split("\n")
    buffered = done ? "" : (parts.pop() ?? "")
    for (const part of parts) {
      if (!part.trim()) continue
      let line: { type?: string; name?: string; delta?: unknown; body?: unknown; error?: string }
      try {
        line = JSON.parse(part)
      } catch {
        throw new Error("Sorry, I couldn't understand that response. Please try again.")
      }
      if (line.type === "tool" && typeof line.name === "string") onTool(line.name)
      else if (line.type === "text" && typeof line.delta === "string") onText?.(line.delta)
      else if (line.type === "text_reset") onText?.(null)
      else if (line.type === "done") return { ok: true, status: response.status, data: line.body }
      else if (line.type === "error") return { ok: false, status: 500, data: { error: line.error } }
    }
    if (done) throw new Error("The reply stopped before it finished. Please try again.")
  }
}

/** "get_pacing_attention" → "Using pacing attention". */
export function toolStepLabel(name: string): string {
  return `Using ${name.replace(/^(get|query|search|run)_/, "").replace(/_/g, " ")}`
}
