/**
 * NDJSON for one AVA turn (switch `ava_streaming`): `{"type":"tool","name"}`
 * as each tool starts, then `{"type":"done","body"}` with the same body the
 * JSON response carries, or `{"type":"error","error"}`. Only tool names
 * stream: the reply arrives whole, so a tainted reply is cleaned first.
 * Stop (the client closes the response, or the request aborts) aborts the turn.
 */
export function streamTurn(
  requestSignal: AbortSignal,
  run: (signal: AbortSignal, onToolStart: (name: string) => void) => Promise<unknown>,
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
        const body = await run(stop.signal, (name) => send({ type: "tool", name }))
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
