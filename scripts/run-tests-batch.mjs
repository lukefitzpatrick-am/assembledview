/**
 * Worker for scripts/run-tests.mjs: runs several shareable node:test files of one
 * folder in this one process (`isolation: "none"`) and sends every test event to
 * the parent over IPC, so the parent counts them exactly as it counts a file run
 * in its own process. Started by the runner with the test shims, never by hand.
 *
 * usage (by the runner): node <shims> scripts/run-tests-batch.mjs <timeout ms> <file> ...
 */
import { run } from "node:test"

const [timeoutArg, ...files] = process.argv.slice(2)
const EVENTS = ["test:enqueue", "test:pass", "test:fail", "test:summary"]

/** The fields the runner reads, as plain values: a test's error can hold anything, which IPC may not clone. */
function plain({ file, name, nesting, skip, todo, details, counts }) {
  const err = details?.error
  const cause = err?.cause
  const error = err && {
    failureType: err.failureType,
    message: String(err.message ?? err),
    stack: typeof err.stack === "string" ? err.stack : undefined,
    cause: cause && { message: String(cause.message ?? cause), stack: typeof cause.stack === "string" ? cause.stack : undefined },
  }
  return { file, name: String(name ?? ""), nesting, skip, todo, details: details && { type: details.type, error }, counts }
}

const stream = run({ files, isolation: "none", timeout: Number(timeoutArg) })
const sends = []
for (const type of EVENTS) {
  stream.on(type, (data) => {
    sends.push(new Promise((resolve) => process.send({ type, data: plain(data) }, resolve)))
  })
}
stream.resume()
await new Promise((resolve) => stream.on("end", resolve))
await Promise.all(sends)
process.disconnect()
