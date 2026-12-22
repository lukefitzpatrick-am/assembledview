/**
 * One test runner. Test files are found by name, never listed (B47, S29 A).
 *
 * - A test file is any `*.test.{ts,tsx,mts,mjs,cjs}` or `*.node-test.ts`
 *   outside node_modules (anywhere) and `dist`, `coverage` and dot folders
 *   (repo root only). A `*.test.js`, `*.test.jsx` or `*.spec.*` file fails the
 *   run by name: no runner takes it.
 * - A file that imports `vitest` runs in Vitest (`vitest.config.ts` reads
 *   the same list). A file that imports `node:test` runs in node:test with
 *   the route shims (module mocks, server-only, tsx). A test file that
 *   imports neither, or both, fails the run: it would run nowhere.
 * - node:test files go to `run({ files })` as literal paths, so a path with
 *   `[slug]` runs (C-179: `node --test <path>` reads it as a glob and runs 0).
 * - A node:test file that reports no test at all (none ran, skipped or todo)
 *   fails the run. A skipped suite counts as skipped, so a database suite with
 *   no database passes as skipped.
 * - A node:test file's results must add up (RUNFIX). The run fails, naming the
 *   file and its counts, when the file exits non-zero or times out, when its
 *   own summary never arrives, or when it reports fewer results (pass, fail,
 *   skip or todo, suites included) than tests it started.
 * - No `forceExit`: it made each child call process.exit() once its known tests
 *   ended, which dropped the tail of its results still queued on the pipe and
 *   never ran a test registered after a top-level await. A file that hangs is
 *   stopped by FILE_TIMEOUT_MS instead. The runner exits 10 s after its result
 *   even when a timed-out child ignores SIGTERM and is still alive.
 * - Every test child runs with TZ=UTC, as CI and Vercel do, so a zone-less
 *   formatter built at module load cannot pass here on a Melbourne host.
 * - A file may move itself to Melbourne with a first-line pin (RUNFIX2fix,
 *   V32): `@/lib/testing/melbourneZone` when only the browser runs its subject,
 *   `@/lib/testing/bothZones` when the browser and the server both do. After
 *   the first pass the runner runs every `bothZones` file again with
 *   RUN_TESTS_UTC_PASS=1, which keeps it in UTC. The second pass fails the run
 *   on the same terms as the first.
 * - run() starts each file with this process's exec flags too, so start the
 *   runner as a file (`node scripts/run-tests.mjs`), never with `node -e`.
 *
 * usage: node scripts/run-tests.mjs [prefix ...]
 *   No prefix runs every test file. A prefix selects the files whose repo
 *   path (forward slashes) starts with it: a folder, a file, or a file stem.
 *   The named `test:*` scripts in package.json are prefixes of this runner.
 */
import { spawn, spawnSync } from "node:child_process"
import os from "node:os"
import path from "node:path"
import { run } from "node:test"
import { fileURLToPath } from "node:url"
import { spec, tap } from "node:test/reporters"

import { findTests, ROOT } from "./test-files.mjs"

const SHIMS = [
  "--experimental-test-module-mocks",
  "--import",
  "./scripts/test-shims/register-server-only.mjs",
  "--require",
  "./scripts/test-shims/mock-server-only.cjs",
  "--import",
  "tsx",
]

// A per-file cap (run()'s `timeout`, inherited by each file's test), so a file whose process never ends
// fails by name. The slowest file of 240 took 6 s on a loaded 2-core box; 5 minutes leaves room and still
// fits CI's 40-minute job. Node's own default is no limit.
const FILE_TIMEOUT_MS = 5 * 60 * 1000

/** The files a list of prefixes selects (all when there is none). */
export function selectTests(tests, prefixes) {
  return prefixes.length === 0 ? tests : tests.filter((t) => prefixes.some((p) => t.file.startsWith(p)))
}

/** node:test files that reported no test: `counts` is keyed by absolute path. */
function filesWithNoTests(files, counts, root = ROOT) {
  return files.filter((f) => {
    const row = counts.get(path.resolve(root, f))
    return !row || row.ran + row.skipped + row.todo === 0
  })
}

/** Why Node failed a file's own placeholder test: a timeout, a signal or an exit code. */
function exitReason(err) {
  if (err?.failureType === "testTimeoutFailure") return `timed out after ${FILE_TIMEOUT_MS / 1000} s`
  return err?.signal ? `killed by ${err.signal}` : `exit code ${err?.exitCode ?? err?.failureType}`
}

/** Why a file's results do not add up, or null when they do. */
function shortfall(row) {
  if (row.exit) return row.exit
  if (!row.summary) return "exited without its summary"
  if (row.results < row.started) return "fewer results than tests started"
  return null
}

function moduleMocksWork() {
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const probe = `import { mock } from "node:test"; process.exit(typeof mock.module === "function" ? 0 : 3)`
  return spawnSync(process.execPath, [SHIMS[0], "--input-type=module", "-e", probe], { env }).status === 0
}

const BATCH_WORKER = fileURLToPath(new URL("./run-tests-batch.mjs", import.meta.url))
const VERBOSE = process.env.RUN_TESTS_VERBOSE === "1"

/** One folder's shareable files run in one worker process; its events come back over IPC. */
function runBatch(files, root, onEvent) {
  return new Promise((resolve) => {
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT
    const child = spawn(process.execPath, [...SHIMS, BATCH_WORKER, String(FILE_TIMEOUT_MS), ...files.map((f) => path.resolve(root, f))], {
      env,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
    })
    let output = ""
    child.stdout.on("data", (d) => (output += d))
    child.stderr.on("data", (d) => (output += d))
    let summary = null
    child.on("message", ({ type, data }) => {
      if (type === "test:summary" && !data.file) summary = data.counts
      else onEvent(type, data)
    })
    const timer = setTimeout(() => child.kill("SIGKILL"), FILE_TIMEOUT_MS)
    child.on("close", (code, signal) => {
      clearTimeout(timer)
      const exit = signal ? (signal === "SIGKILL" ? `timed out after ${FILE_TIMEOUT_MS / 1000} s` : `killed by ${signal}`) : code !== 0 ? `exit code ${code}` : null
      resolve({ files, summary, exit, output })
    })
  })
}

/** Runs `work` over `items`, `limit` at a time. */
async function pool(items, limit, work) {
  const queue = [...items]
  const out = []
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) out.push(await work(queue.shift()))
  }))
  return out
}

/** A failing test, in a few lines: where, what, and the top of the stack. */
function printFailure({ file, name, error }, root) {
  const where = file ? path.relative(root, file).split(path.sep).join("/") : "(no file)"
  const err = error?.cause ?? error
  const stack = String(err?.stack ?? err?.message ?? err ?? "").split("\n").slice(0, 8).map((l) => `    ${l}`).join("\n")
  console.error(`\n✗ ${where} > ${name}\n${stack}`)
}

async function runNode(files, root, shared = new Set()) {
  if (!moduleMocksWork()) {
    console.error(`[run-tests] Node ${process.versions.node} has no mock.module under ${SHIMS[0]}: tests that need it would skip`)
    return { ok: false, ran: 0, skipped: 0, todo: 0 }
  }
  const counts = new Map()
  const rowOf = (file) => {
    if (!counts.has(file)) counts.set(file, { ran: 0, skipped: 0, todo: 0, started: 0, results: 0, summary: null, exit: null })
    return counts.get(file)
  }
  let failed = 0
  const failures = []
  // Node's placeholder test for the file itself. Node 24 also enqueues it; Node 22 does not.
  const isFilePlaceholder = (file, name, nesting) => nesting === 0 && path.resolve(String(name)) === path.resolve(file)
  const onEvent = (type, { file, name, nesting, skip, todo, details, counts: c }) => {
    if (type === "test:fail" && todo === undefined) {
      failed++
      if (details?.type === "test" || (file && isFilePlaceholder(file, name, nesting))) failures.push({ file, name, error: details?.error })
    }
    if (!file) return
    if (type === "test:enqueue") {
      if (!isFilePlaceholder(file, name, nesting)) rowOf(file).started++
      return
    }
    if (type === "test:summary") {
      rowOf(file).summary = c
      return
    }
    const row = rowOf(file)
    if (isFilePlaceholder(file, name, nesting)) {
      // Node's placeholder for the file: it fails when the process exits non-zero (no failed test to blame) or times out.
      if (type === "test:fail") row.exit = exitReason(details?.error)
      return
    }
    row.results++
    // A suite counts only when it is skipped as a whole (`describe(..., { skip })`, a DB suite with no database).
    if (details?.type !== "test" && !(details?.type === "suite" && skip !== undefined)) return
    if (skip !== undefined) row.skipped++
    else if (todo !== undefined) row.todo++
    else row.ran++
  }

  // Files that need their own process: one child each, as Node runs them.
  const own = files.filter((f) => !shared.has(f))
  const t0 = Date.now()
  if (own.length) {
    const stream = run({
      files: own.map((f) => path.resolve(root, f)),
      execArgv: SHIMS,
      isolation: "process",
      concurrency: os.availableParallelism(),
      timeout: FILE_TIMEOUT_MS,
    })
    for (const type of ["test:enqueue", "test:summary", "test:pass", "test:fail"]) stream.on(type, (e) => onEvent(type, e))
    const out = VERBOSE ? stream.compose(process.stdout.isTTY ? spec : tap) : stream
    if (VERBOSE) out.pipe(process.stdout)
    else out.resume()
    await new Promise((resolve) => out.on("end", resolve))
  }

  // Shareable files: one worker per folder. A batch's results must add up as a whole, and every file in it must report.
  const byFolder = new Map()
  for (const f of files.filter((f) => shared.has(f))) {
    const dir = path.posix.dirname(f)
    byFolder.set(dir, [...(byFolder.get(dir) ?? []), f])
  }
  const t1 = Date.now()
  const batches = await pool([...byFolder.values()], os.availableParallelism(), (b) => runBatch(b, root, onEvent))
  if (process.env.RUN_TESTS_TIMING === "1") console.error(`[run-tests] own-process files ${own.length} ${Math.round((t1 - t0) / 1000)}s, shared files ${files.length - own.length} in ${byFolder.size} batches ${Math.round((Date.now() - t1) / 1000)}s`)
  for (const b of batches) {
    for (const f of b.files) {
      const row = rowOf(path.resolve(root, f))
      row.summary = b.summary
      if (b.exit) row.exit = b.exit
    }
    if ((b.exit || !b.summary) && b.output.trim()) console.error(`\n[run-tests] batch ${path.posix.dirname(b.files[0])} output:\n${b.output.trimEnd()}`)
  }

  if (!VERBOSE) for (const f of failures) printFailure(f, root)
  const rows = [...counts.values()]
  const total = (k) => rows.reduce((sum, r) => sum + r[k], 0)
  const empty = filesWithNoTests(files, counts, root)
  for (const f of empty) console.error(`[run-tests] ${f}: no test ran, skipped or todo. A file with no test fails the run.`)
  const short = files.filter((f) => counts.has(path.resolve(root, f)) && shortfall(counts.get(path.resolve(root, f))))
  for (const f of short) {
    const row = counts.get(path.resolve(root, f))
    const sum = row.summary ? row.summary.tests + row.summary.suites : "none"
    console.error(`[run-tests] ${f}: ${shortfall(row)} (started ${row.started}, results ${row.results}, summary ${sum}). Its results do not add up, so the run fails.`)
  }
  const ok = failed === 0 && empty.length === 0 && short.length === 0
  return { ok, ran: total("ran"), skipped: total("skipped"), todo: total("todo"), shared: byFolder.size }
}

/** Vitest reads its file list from `vitest.config.ts`; a selection passes the chosen files as its filters. */
function runVitest(files, root) {
  const bin = path.join(root, "node_modules", "vitest", "vitest.mjs")
  // Quiet by default: a dot per file, every failure in full, and console output only from failing tests. RUN_TESTS_VERBOSE=1 lists every test.
  const reporter = VERBOSE ? [] : ["--reporter=dot", "--silent=passed-only"]
  return spawnSync(process.execPath, [bin, "run", ...reporter, ...files], { cwd: root, stdio: "inherit" }).status === 0
}

export async function main(prefixes, root = ROOT) {
  const started = Date.now()
  process.env.TZ = "UTC" // inherited by every test child (node:test and Vitest), as on CI and Vercel
  delete process.env.RUN_TESTS_UTC_PASS // first pass: a bothZones file runs in Melbourne
  const tests = findTests(root)
  if (tests.length === 0) {
    console.error(`[run-tests] found no test files under ${root}`)
    return 1
  }
  const orphans = tests.filter((t) => t.runner === null)
  for (const t of orphans) {
    console.error(
      `[run-tests] ${t.file}: no runner takes it. A test file is named *.test.{ts,tsx,mts,mjs,cjs} or *.node-test.ts and imports vitest or node:test, not both.`,
    )
  }
  const picked = selectTests(tests, prefixes)
  if (picked.length === 0) {
    console.error(`[run-tests] no test file starts with ${prefixes.join(", ")}`)
    return 1
  }
  const nodeFiles = picked.filter((t) => t.runner === "node").map((t) => t.file)
  const vitestFiles = picked.filter((t) => t.runner === "vitest").map((t) => t.file)
  const shared = new Set(picked.filter((t) => t.shared).map((t) => t.file))
  const node = nodeFiles.length ? await runNode(nodeFiles, root, shared) : { ok: true, ran: 0, skipped: 0, todo: 0 }
  const vitestOk = vitestFiles.length ? runVitest(prefixes.length ? vitestFiles : [], root) : true
  const secs = Math.round((Date.now() - started) / 1000)
  console.log(
    `# run-tests: node:test files ${nodeFiles.length} (ran ${node.ran}, skipped ${node.skipped}, todo ${node.todo}), ` +
      `vitest files ${vitestFiles.length}, ${secs}s`,
  )
  const utcOk = await runUtcPass(picked.filter((t) => t.bothZones && t.runner !== null), root)
  return node.ok && vitestOk && utcOk && orphans.length === 0 ? 0 : 1
}

/** Second pass: files whose subject the browser and the server both reach run again in UTC, the server's zone. */
async function runUtcPass(tests, root) {
  if (tests.length === 0) return true
  const started = Date.now()
  const nodeFiles = tests.filter((t) => t.runner === "node").map((t) => t.file)
  const vitestFiles = tests.filter((t) => t.runner === "vitest").map((t) => t.file)
  process.env.RUN_TESTS_UTC_PASS = "1" // read by lib/testing/bothZones in every child of this pass
  const node = nodeFiles.length ? await runNode(nodeFiles, root) : { ok: true, ran: 0, skipped: 0, todo: 0 }
  const vitestOk = vitestFiles.length ? runVitest(vitestFiles, root) : true
  delete process.env.RUN_TESTS_UTC_PASS
  const secs = Math.round((Date.now() - started) / 1000)
  console.log(
    `# run-tests: UTC pass of both-zone files: node:test files ${nodeFiles.length} (ran ${node.ran}, skipped ${node.skipped}, todo ${node.todo}), ` +
      `vitest files ${vitestFiles.length}, ${secs}s`,
  )
  return node.ok && vitestOk
}

// By file name, not a resolved path: a drive letter case or junction on Windows would make a path compare fail and exit 0 having run nothing.
if (path.basename(process.argv[1] ?? "") === "run-tests.mjs") {
  process.chdir(ROOT)
  process.exitCode = await main(process.argv.slice(2))
  // A timed-out child that ignores SIGTERM keeps its handle, and so this process, alive. The exit code is set: give stdout 10 s to drain, then exit.
  setTimeout(() => process.exit(), 10_000).unref()
}
