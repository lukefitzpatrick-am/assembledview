#!/usr/bin/env node
// Runs `next build` and fails when the whole process tree (main process,
// compile worker, static workers) goes over a memory ceiling. The Vercel
// standard builder has 8 GB; a build that needs more is killed mid-compile.
//
//   node scripts/check-build-memory.mjs            ceiling 5500 MB
//   BUILD_MEMORY_LIMIT_MB=6000 node scripts/check-build-memory.mjs
//
// Samples /proc once a second (Linux only: CI and Vercel). Elsewhere it runs
// the build and skips the check. See docs/brain/BUILD-MEMORY.md.
import { spawn } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

const limitMb = Number(process.env.BUILD_MEMORY_LIMIT_MB ?? 5500)
const nextBin = path.join("node_modules", "next", "dist", "bin", "next")
const child = spawn(process.execPath, [nextBin, "build"], { stdio: "inherit" })
const canSample = process.platform === "linux"

function treeRssBytes(rootPid) {
  const children = new Map()
  const rss = new Map()
  for (const entry of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const stat = fs.readFileSync(`/proc/${entry}/stat`, "utf8")
      // Fields after the ")" that closes the command name: state ppid ... rss is the 22nd.
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
      const pid = Number(entry)
      rss.set(pid, Number(fields[21]) * 4096)
      const ppid = Number(fields[1])
      if (!children.has(ppid)) children.set(ppid, [])
      children.get(ppid).push(pid)
    } catch {
      // the process ended between readdir and read
    }
  }
  let total = 0
  const stack = [rootPid]
  while (stack.length) {
    const pid = stack.pop()
    total += rss.get(pid) ?? 0
    stack.push(...(children.get(pid) ?? []))
  }
  return total
}

let peak = 0
const timer = canSample
  ? setInterval(() => {
      peak = Math.max(peak, treeRssBytes(child.pid))
    }, 1000)
  : null

child.on("exit", (code, signal) => {
  if (timer) clearInterval(timer)
  if (code !== 0) {
    console.error(`check-build-memory: next build failed (${signal ?? `exit ${code}`})`)
    process.exit(code || 1)
  }
  if (!canSample) {
    console.log("check-build-memory: not Linux, build passed, memory not checked")
    return
  }
  const peakMb = Math.round(peak / 2 ** 20)
  console.log(`check-build-memory: peak ${peakMb} MB (process tree RSS), ceiling ${limitMb} MB`)
  if (peakMb > limitMb) {
    console.error("check-build-memory: over the ceiling. Read docs/brain/BUILD-MEMORY.md before raising it.")
    process.exit(1)
  }
})
