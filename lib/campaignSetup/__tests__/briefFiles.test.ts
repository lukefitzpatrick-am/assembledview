import assert from "node:assert/strict"
import test from "node:test"

import type { CampaignBriefFile } from "@/db/schema/campaignSetups"
import { BRIEF_FOLDER, claimNext, clearErrors, fileBriefsWith, isBriefPathFor, isWaiting, type FileDeps } from "../briefFiles.server"

const f = (name: string, extra: Partial<CampaignBriefFile> = {}): CampaignBriefFile => ({ name, pathname: `campaign-setup/krusty012/${name}`, size: 10, contentType: "application/pdf", uploadedAt: "2026-12-10T00:00:00Z", ...extra })

test("only files inside the campaign's own Blob folder", () => {
  assert.equal(isBriefPathFor("campaign-setup/krusty012/brief-x1.pdf", "KRUSTY012"), true)
  assert.equal(isBriefPathFor("campaign-setup/krusty013/brief.pdf", "krusty012"), false)
  assert.equal(isBriefPathFor("campaign-setup/krusty012/../x.pdf", "krusty012"), false)
  assert.equal(isBriefPathFor("campaign-setup/krusty012/a/b.pdf", "krusty012"), false)
})

/** In-memory deps that behave like the row-locked store. */
function memDeps(list: CampaignBriefFile[], seen: string[], uploads: Partial<Record<string, { name: string; adopted?: boolean }>> = {}) {
  let clock = 0
  const d: FileDeps = {
    writer: {
      siteId: async () => "site-1",
      ensureFolder: async (_s, parent, name) => {
        seen.push(`folder:${parent}/${name}`)
        return { id: "brief-folder", name, webUrl: "", driveId: "", made: false }
      },
      uploadNewFile: async (_s, parent, name, _b, opts) => {
        seen.push(`upload:${parent}/${name}${opts?.adoptSameSize ? ":adopt" : ""}`)
        return { webUrl: `https://x/${name}`, ...(uploads[name] ?? { name }) }
      },
    },
    readBlob: async (p) => (p.endsWith("gone.pdf") ? null : new Uint8Array([1])),
    claim: async (now) => claimNext(list, now).result,
    finish: async (pathname, patch) => {
      Object.assign(list.find((x) => x.pathname === pathname)!, patch)
    },
    waiting: async () => list.filter((f) => isWaiting(f, Date.parse("2026-12-10T01:00:00Z"))).length,
    now: () => new Date(Date.parse("2026-12-10T01:00:00Z") + clock++ * 1000).toISOString(),
  }
  return d
}

test("files one waiting brief per call into 01. Brief; a failure is marked and skipped after", async () => {
  const seen: string[] = []
  const list = [f("done.pdf", { filedAt: "x" }), f("gone.pdf"), f("brief.pdf")]
  const d = memDeps(list, seen, { "brief.pdf": { name: "brief (2).pdf" } })
  const target = { sitePath: "/sites/cli-krusty", campaignFolderId: "camp" }
  const r1 = await fileBriefsWith(target, d)
  assert.deepEqual(r1, { filed: 0, failed: 1, more: true })
  assert.match(list[1].filedError ?? "", /could not be read/)
  assert.equal(list[1].filingStartedAt, null)
  const r2 = await fileBriefsWith(target, d)
  assert.deepEqual(r2, { filed: 1, failed: 0, more: false })
  assert.equal(list[2].filedName, "brief (2).pdf")
  assert.deepEqual(seen, [`folder:camp/${BRIEF_FOLDER}`, `folder:camp/${BRIEF_FOLDER}`, "upload:brief-folder/brief.pdf"])
  assert.deepEqual(await fileBriefsWith(target, d), { filed: 0, failed: 0, more: false })
  // File the brief now: failures are cleared and tried again.
  clearErrors(list)
  assert.equal(list[1].filedError, null)
  assert.deepEqual(await fileBriefsWith(target, d), { filed: 0, failed: 1, more: false })
})

test("a live claim blocks a second run; a stale one is taken over and may adopt the earlier upload", async () => {
  const now = "2026-12-10T01:00:00Z"
  const live = [f("a.pdf", { filingStartedAt: "2026-12-10T00:55:00Z" })]
  assert.equal(claimNext(live, now).result, null)
  const stale = [f("a.pdf", { filingStartedAt: "2026-12-10T00:45:00Z" })]
  const got = claimNext(stale, now).result
  assert.equal(got?.retry, true)
  assert.equal(stale[0].filingStartedAt, now)
  const seen: string[] = []
  const list = [f("a.pdf", { filingStartedAt: "2026-12-10T00:40:00Z" })]
  const r = await fileBriefsWith({ sitePath: "/sites/cli-krusty", campaignFolderId: "camp" }, memDeps(list, seen, { "a.pdf": { name: "a.pdf", adopted: true } }))
  assert.equal(r.filed, 1)
  assert.ok(seen.includes("upload:brief-folder/a.pdf:adopt"))
  assert.equal(list[0].filingStartedAt, null)
})
