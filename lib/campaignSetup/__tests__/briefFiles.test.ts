import assert from "node:assert/strict"
import test from "node:test"

import type { CampaignBriefFile } from "@/db/schema/campaignSetups"
import { BRIEF_FOLDER, fileBriefsWith, isBriefPathFor, type FileDeps } from "../briefFiles.server"

const f = (name: string, extra: Partial<CampaignBriefFile> = {}): CampaignBriefFile => ({ name, pathname: `campaign-setup/krusty012/${name}`, size: 10, contentType: "application/pdf", uploadedAt: "2026-12-10T00:00:00Z", ...extra })

test("only files inside the campaign's own Blob folder", () => {
  assert.equal(isBriefPathFor("campaign-setup/krusty012/brief-x1.pdf", "KRUSTY012"), true)
  assert.equal(isBriefPathFor("campaign-setup/krusty013/brief.pdf", "krusty012"), false)
  assert.equal(isBriefPathFor("campaign-setup/krusty012/../x.pdf", "krusty012"), false)
  assert.equal(isBriefPathFor("campaign-setup/krusty012/a/b.pdf", "krusty012"), false)
})

test("files the unfiled ones into 01. Brief, keeps going after a failure, saves after each", async () => {
  const seen: string[] = []
  const saves: CampaignBriefFile[][] = []
  const d: FileDeps = {
    writer: {
      siteId: async () => "site-1",
      ensureFolder: async (_s, parent, name) => {
        seen.push(`folder:${parent}/${name}`)
        return { id: "brief-folder", name, webUrl: "", driveId: "", made: false }
      },
      uploadNewFile: async (_s, parent, name) => {
        seen.push(`upload:${parent}/${name}`)
        return { name: name === "brief.pdf" ? "brief (2).pdf" : name, webUrl: `https://x/${name}` }
      },
    },
    readBlob: async (p) => (p.endsWith("gone.pdf") ? null : new Uint8Array([1])),
    save: async (files) => {
      saves.push(files.map((x) => ({ ...x })))
    },
    now: () => "2026-12-10T01:00:00Z",
  }
  const r = await fileBriefsWith([f("done.pdf", { filedAt: "x" }), f("brief.pdf"), f("gone.pdf")], { sitePath: "/sites/cli-krusty", campaignFolderId: "camp" }, d)
  assert.equal(r.filed, 1)
  assert.equal(r.failed, 1)
  assert.deepEqual(seen, [`folder:camp/${BRIEF_FOLDER}`, "upload:brief-folder/brief.pdf"])
  assert.equal(r.files[1].filedName, "brief (2).pdf")
  assert.match(r.files[2].filedError ?? "", /could not be read/)
  assert.equal(saves.length, 2)
})
