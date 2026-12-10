import assert from "node:assert/strict"
import test from "node:test"

import { GraphReadError, type GraphReader } from "../graph"
import { scanM365, sitePathOf } from "../scan"

const f = (id: string, name: string, site = "cli-krusty") => ({ id, name, webUrl: `https://x.sharepoint.com/sites/${site}/${id}`, driveId: "d1" })

function reader(overrides: Partial<GraphReader> = {}): GraphReader & { sitesRead: string[] } {
  const sitesRead: string[] = []
  return {
    sitesRead,
    listTeams: async () => [
      { id: "t1", displayName: "Krusty Krab-krusty" },
      { id: "t2", displayName: "Humanforce" },
      { id: "t3", displayName: "Chum Bucket-chum" },
    ],
    listChannels: async () => [{ id: "g", displayName: "General", webUrl: "https://teams.microsoft.com/l/channel/g" }],
    listRootFolders: async (sitePath) => {
      sitesRead.push(sitePath)
      if (sitePath === "/sites/cli-chum") throw new GraphReadError(403, "not shared")
      if (sitePath === "/sites/humanforce") return { siteUrl: "https://x.sharepoint.com/sites/humanforce", folders: [f("h1", "Launch - hf001", "humanforce")] }
      return { siteUrl: "https://x.sharepoint.com/sites/cli-krusty", folders: [f("k1", "Summer - krusty012"), f("k2", "Brand guidelines")] }
    },
    ...overrides,
  }
}

test("first scan links the client and its campaign, lists the rest, and keeps going past one team's error", async () => {
  const r = reader()
  const { inserts, report } = await scanM365({ reader: r, avCodes: ["krusty", "chum", "hf", "plank"], avMbas: ["KRUSTY012", "hf001"], existing: [] })
  assert.deepEqual(
    inserts.map((i) => [i.recordType, i.recordKey]),
    [
      ["client", "krusty"],
      ["campaign", "KRUSTY012"],
    ],
  )
  assert.equal(inserts[0].channelWebUrl, "https://teams.microsoft.com/l/channel/g")
  assert.deepEqual(report.unmatchedTeams.map((t) => t.id), ["t2"])
  assert.deepEqual(report.unmatchedFolders.map((u) => u.folder.id), ["k2"])
  assert.deepEqual(report.avClientsWithoutTeam, ["hf", "plank"])
  assert.equal(report.errors.length, 1)
  assert.equal(report.errors[0].code, "chum")
})

test("a rescan never re-adds links and reads person-linked Teams through their stored site", async () => {
  const r = reader()
  const { inserts, report } = await scanM365({
    reader: r,
    avCodes: ["krusty", "hf"],
    avMbas: ["KRUSTY012", "hf001"],
    existing: [
      { recordType: "client", recordKey: "krusty", itemId: null, teamId: "t1", webUrl: "https://x.sharepoint.com/sites/cli-krusty" },
      { recordType: "campaign", recordKey: "KRUSTY012", itemId: "k1" },
      { recordType: "not_a_campaign", recordKey: "k2", itemId: "k2" },
      { recordType: "client", recordKey: "hf", itemId: null, teamId: "t2", webUrl: "https://x.sharepoint.com/sites/humanforce" },
    ],
  })
  assert.deepEqual(inserts.map((i) => [i.recordType, i.recordKey, i.clientCode]), [["campaign", "hf001", "hf"]])
  assert.ok(r.sitesRead.includes("/sites/humanforce"))
  assert.ok(r.sitesRead.includes("/sites/cli-krusty"), "a Team the scan linked is still read")
  assert.deepEqual(report.unmatchedTeams.map((t) => t.id), ["t3"], "chum is not an AV code here")
  assert.deepEqual(report.unmatchedFolders, [])
})

test("a rescan links a new campaign folder of a client linked before, and drops non-https addresses", async () => {
  const r = reader({
    listRootFolders: async () => ({
      siteUrl: "https://x.sharepoint.com/sites/cli-krusty",
      folders: [f("k1", "Summer - krusty012"), f("k3", "Winter - krusty013"), { id: "k4", name: "Bad - krusty014", webUrl: "javascript:alert(1)", driveId: "d1" }],
    }),
  })
  const { inserts } = await scanM365({
    reader: r,
    avCodes: ["krusty"],
    avMbas: ["KRUSTY012", "krusty013", "krusty014"],
    existing: [
      { recordType: "client", recordKey: "krusty", itemId: null, teamId: "t1", webUrl: "https://x.sharepoint.com/sites/cli-krusty" },
      { recordType: "campaign", recordKey: "KRUSTY012", itemId: "k1" },
    ],
  })
  assert.deepEqual(inserts.map((i) => i.recordKey), ["krusty013"])
})

test("a Team marked not a client leaves the to-do list", async () => {
  const { report } = await scanM365({
    reader: reader(),
    avCodes: ["krusty"],
    avMbas: [],
    existing: [{ recordType: "not_a_client", recordKey: "t2", itemId: null, teamId: "t2" }],
  })
  assert.deepEqual(report.unmatchedTeams.map((t) => t.id), ["t3"])
})

test("Microsoft busy stops the whole scan", async () => {
  const r = reader({ listChannels: async () => { throw new GraphReadError(429, "busy") } })
  await assert.rejects(scanM365({ reader: r, avCodes: ["krusty"], avMbas: [], existing: [] }), GraphReadError)
})

test("sitePathOf", () => {
  assert.equal(sitePathOf("https://x.sharepoint.com/sites/cli-krusty/Shared Documents"), "/sites/cli-krusty")
  assert.equal(sitePathOf("/sites/humanforce"), "/sites/humanforce")
  assert.equal(sitePathOf("https://x.sharepoint.com/teams/foo"), null)
  assert.equal(sitePathOf(null), null)
})
