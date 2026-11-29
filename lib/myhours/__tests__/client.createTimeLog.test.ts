import assert from "node:assert/strict"
import { test } from "node:test"

import {
  MYHOURS_API_BASE,
  MYHOURS_AUTH_ERROR_MESSAGE,
  MyHoursAuthError,
  MyHoursClient,
} from "../client.js"

const input = {
  date: "2026-08-12",
  duration: 3_600,
  note: "Campaign reporting",
  projectId: 101,
  taskId: 202,
  userId: 303,
}

test("createTimeLog posts the duration-based time log body", async () => {
  let request:
    | { input: RequestInfo | URL; init: RequestInit | undefined }
    | undefined
  const client = new MyHoursClient({
    getApiKey: () => "test-key",
    transport: async (requestInput, init) => {
      request = { input: requestInput, init }
      return Response.json({ id: 404, ...input }, { status: 201 })
    },
  })

  const created = await client.createTimeLog(input)

  assert.equal(String(request?.input), `${MYHOURS_API_BASE}/TimeLogs`)
  assert.equal(request?.init?.method, "POST")
  assert.deepEqual(JSON.parse(String(request?.init?.body)), input)
  assert.equal(created.id, 404)
})

test("createTimeLog fails loudly on 401 without retrying", async () => {
  let calls = 0
  const client = new MyHoursClient({
    getApiKey: () => "bad-key",
    maxRetries: 4,
    transport: async () => {
      calls += 1
      return new Response("unauthorised", { status: 401 })
    },
  })

  await assert.rejects(
    () => client.createTimeLog(input),
    (error: unknown) =>
      error instanceof MyHoursAuthError &&
      error.message === MYHOURS_AUTH_ERROR_MESSAGE
  )
  assert.equal(calls, 1)
})

test("createTimeLog never retries a 5xx, so one Confirm cannot write twice", async () => {
  let calls = 0
  const client = new MyHoursClient({
    getApiKey: () => "test-key",
    maxRetries: 4,
    sleep: async () => {},
    transport: async () => {
      calls += 1
      return new Response("bad gateway", { status: 502 })
    },
  })

  await assert.rejects(() => client.createTimeLog(input), /502/)
  assert.equal(calls, 1)
})

test("createTimeLog still retries a 429, and reads still retry a 5xx", async () => {
  const statuses = [429, 201]
  const postClient = new MyHoursClient({
    getApiKey: () => "test-key",
    sleep: async () => {},
    transport: async () => {
      const status = statuses.shift()
      return status === 201
        ? Response.json({ id: 9, ...input }, { status })
        : new Response("slow down", { status })
    },
  })
  assert.equal((await postClient.createTimeLog(input)).id, 9)
  assert.equal(statuses.length, 0)

  let reads = 0
  const readClient = new MyHoursClient({
    getApiKey: () => "test-key",
    sleep: async () => {},
    transport: async () => {
      reads += 1
      return reads === 1
        ? new Response("unavailable", { status: 503 })
        : Response.json([])
    },
  })
  assert.deepEqual(await readClient.listUsers(), [])
  assert.equal(reads, 2)
})
