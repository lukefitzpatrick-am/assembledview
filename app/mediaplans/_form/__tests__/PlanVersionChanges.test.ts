import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { neighbourVersions, versionStampLine } from "../PlanVersionChanges"

test("previous and next step through saved versions only", () => {
  assert.deepEqual(neighbourVersions([1, 2, 4, 5], 4), { previous: 2, next: 5 })
  assert.deepEqual(neighbourVersions([1, 2], 1), { previous: null, next: 2 })
  assert.deepEqual(neighbourVersions([1, 2], 2), { previous: 1, next: null })
  assert.deepEqual(neighbourVersions([1, 2], 9), { previous: null, next: null })
})

test("who saved it: the publisher, or a plain note for an unpublished save", () => {
  const published = versionStampLine({
    versionNumber: 3,
    createdAt: "2026-12-01T00:00:00Z",
    publishedAt: "2026-12-01T00:00:00Z",
    publishedBy: "jenny@example.com",
  })
  assert.match(published, /^Published by jenny@example\.com on /)
  assert.match(
    versionStampLine({ versionNumber: 1, createdAt: "2026-07-01T00:00:00Z", publishedAt: "2026-07-01T00:00:00Z", publishedBy: "backfill:vp-1" }),
    /^Published by someone not recorded on /,
  )
  assert.match(
    versionStampLine({ versionNumber: 2, createdAt: "2026-12-01T00:00:00Z", publishedAt: null, publishedBy: null }),
    /^Saved on .*not published/,
  )
})

test("edit page: a Changes button beside the version picker opens the read-only panel; create has none", () => {
  const edit = readFileSync(join(process.cwd(), "app/mediaplans/mba/[mba_number]/edit/page.tsx"), "utf8")
  const create = readFileSync(join(process.cwd(), "app/mediaplans/create/page.tsx"), "utf8")
  assert.match(edit, /onClick=\{\(\) => setVersionChangesOpen\(true\)\}\s*>\s*Changes\s*<\/Button>/)
  assert.match(edit, /<PlanVersionChanges\s+open=\{versionChangesOpen\}/)
  assert.doesNotMatch(create, /PlanVersionChanges/)
  // Read-only: the panel never touches the form or saves.
  const panel = readFileSync(join(process.cwd(), "app/mediaplans/_form/PlanVersionChanges.tsx"), "utf8")
  assert.doesNotMatch(panel, /method:\s*"(POST|PUT|PATCH|DELETE)"|useFormContext|setValue\(/)
})
