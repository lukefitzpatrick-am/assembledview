/**
 * NDJSON for one AVA turn (switch `ava_streaming`): `{"type":"tool","name"}`
 * as each tool starts, `{"type":"text","delta"}` while an untainted call writes
 * (`{"type":"text_reset"}` when that text turns out not to be the reply), then
 * `{"type":"done","body"}` with the same body the JSON response carries, or
 * `{"type":"error","error"}`. `done` replaces the streamed text.
 * Stop (the client closes the response, or the request aborts) aborts the turn.
 */
export function streamTurn(
  requestSignal: AbortSignal,
  run: (
    signal: AbortSignal,
    onToolStart: (name: string) => void,
    onText: (delta: string | null) => void,
  ) => Promise<unknown>,
): Response {
  const stop = new AbortController()
  const onRequestAbort = () => stop.abort()
  requestSignal.addEventListener("abort", onRequestAbort, { once: true })
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (line: object) => {
        if (!stop.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`))
      }
      try {
        const body = await run(
          stop.signal,
          (name) => send({ type: "tool", name }),
          (delta) => send(delta === null ? { type: "text_reset" } : { type: "text", delta }),
        )
        send({ type: "done", body })
      } catch (error) {
        if (!stop.signal.aborted) {
          console.error("[AVA v2]", error)
          send({ type: "error", error: error instanceof Error ? error.message : "Unknown error" })
        }
      } finally {
        requestSignal.removeEventListener("abort", onRequestAbort)
        if (!stop.signal.aborted) controller.close()
      }
    },
    cancel() {
      stop.abort()
    },
  })

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  })
}
