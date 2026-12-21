import assert from "node:assert/strict"
import test from "node:test"

import {
  clientMatchFor,
  codeFromTeamName,
  isSkippedFolder,
  matchCampaignFolders,
  mbaFromFolderName,
  splitTeams,
  type TeamContents,
} from "../match"

test("codeFromTeamName takes the letters after the last hyphen, lower case", () => {
  assert.equal(codeFromTeamName("Krusty Krab-krusty"), "krusty")
  assert.equal(codeFromTeamName("Golf Australia - GOLF "), "golf")
  assert.equal(codeFromTeamName("Treasury Wine Collective"), null)
  assert.equal(codeFromTeamName("Client-123"), null)
})

test("mbaFromFolderName reads an MBA at the end of the name, any case", () => {
  assert.equal(mbaFromFolderName("Social Boosting - BICAU003"), "bicau003")
  assert.equal(mbaFromFolderName("Summer burgers - krusty012"), "krusty012")
  assert.equal(mbaFromFolderName("krusty012"), "krusty012")
  assert.equal(mbaFromFolderName("Brand guidelines"), null)
  // Looks like an MBA; the AV check decides (reason mba_not_in_av).
  assert.equal(mbaFromFolderName("Reports FY2027"), "fy2027")
})

test("General and zz folders are skipped", () => {
  assert.equal(isSkippedFolder("General"), true)
  assert.equal(isSkippedFolder("zz Legacy (Drive)"), true)
  assert.equal(isSkippedFolder("zz Previous Campaigns"), true)
  assert.equal(isSkippedFolder("zz - Summer Sale - BOSS009"), false, "a campaign's own zz folder can still be linked (Q911)")
  assert.equal(isSkippedFolder("Summer burgers - krusty012"), false)
})

test("splitTeams sends unknown codes and shared codes to a person", () => {
  const r = splitTeams(
    [
      { id: "t1", displayName: "Krusty Krab-krusty" },
      { id: "t2", displayName: "Chum Bucket-chum" },
      { id: "t3", displayName: "Chum Bucket Old-chum" },
      { id: "t4", displayName: "Humanforce" },
      { id: "t5", displayName: "Unknown-zzz" },
    ],
    ["krusty", "CHUM"],
  )
  assert.deepEqual(r.matched, [{ code: "krusty", team: { id: "t1", displayName: "Krusty Krab-krusty" } }])
  assert.deepEqual(r.unmatched.map((t) => t.id).sort(), ["t2", "t3", "t4", "t5"])
})

const folder = (id: string, name: string) => ({ id, name, webUrl: `https://x.sharepoint.com/sites/cli-krusty/Shared Documents/${name}`, driveId: "d1" })
const contents: TeamContents = {
  code: "krusty",
  team: { id: "t1", displayName: "Krusty Krab-krusty" },
  siteUrl: "https://x.sharepoint.com/sites/cli-krusty",
  channels: [
    { id: "c0", displayName: "Krusty Krab-krusty", webUrl: "https://teams.microsoft.com/l/channel/c0" },
    { id: "c1", displayName: "Summer burgers - KRUSTY012", webUrl: "https://teams.microsoft.com/l/channel/c1" },
  ],
  folders: [
    folder("f1", "Summer burgers - krusty012"),
    folder("f2", "Brand guidelines"),
    folder("f3", "Old work - krusty099"),
    folder("f4", "Winter - krusty020"),
    folder("f5", "Winter copy - krusty020"),
    folder("f6", "zz Previous Campaigns"),
    folder("f7", "General"),
    folder("f8", "Linked already - krusty030"),
    folder("f9", "Marked not a campaign"),
  ],
}

test("matchCampaignFolders links one folder per AV MBA and lists the rest", () => {
  const av = new Map([
    ["krusty012", "KRUSTY012"],
    ["krusty020", "krusty020"],
    ["krusty030", "krusty030"],
  ])
  const r = matchCampaignFolders(contents, av, new Set(["f9"]), new Set(["krusty030"]))
  assert.equal(r.matched.length, 1)
  assert.equal(r.matched[0].mba, "KRUSTY012", "AV's own spelling")
  assert.equal(r.matched[0].channel?.id, "c1", "channel matched by name, any case")
  const reasons = Object.fromEntries(r.unmatched.map((u) => [u.folder.id, u.reason]))
  assert.deepEqual(reasons, {
    f2: "no_mba_in_name",
    f3: "mba_not_in_av",
    f4: "same_mba_twice",
    f5: "same_mba_twice",
  })
})

test("clientMatchFor uses the General channel when there is one, else none", () => {
  const withGeneral = { ...contents, channels: [{ id: "g", displayName: "General", webUrl: "https://teams.microsoft.com/l/channel/g" }] }
  assert.equal(clientMatchFor(withGeneral).generalChannelUrl, "https://teams.microsoft.com/l/channel/g")
  const m = clientMatchFor(contents)
  assert.equal(m.generalChannelUrl, null)
  assert.equal(m.driveId, "d1")
  assert.equal(m.siteUrl, "https://x.sharepoint.com/sites/cli-krusty")
})
