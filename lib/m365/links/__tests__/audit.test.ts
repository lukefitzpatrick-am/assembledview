import assert from "node:assert/strict"
import test from "node:test"

import { auditCampaign, fixesStillValid, folderNumber, folderWords } from "../audit"

const template = ["01. Brief", "02. Planning", "04. Media Responses", "05. Media Plan"]
const kid = (id: string, name: string) => ({ id, name })

test("folderNumber and folderWords", () => {
  assert.equal(folderNumber("4. Media Response"), "04")
  assert.equal(folderNumber("Brief"), null)
  assert.equal(folderWords("04. Media Responses"), folderWords("Media response"))
})

test("exact names are OK, near misses are renames, the rest are adds, extras are left alone", () => {
  const a = auditCampaign({
    expectedChannelName: "Patty Launch - krusty012",
    currentName: "patty launch",
    hasChannel: true,
    template,
    children: [kid("a", "01. brief"), kid("b", "4. Media Response"), kid("c", "Planning"), kid("d", "Old stuff")],
  })
  assert.equal(a.channel.rename, true)
  assert.deepEqual(a.folders, [
    { kind: "ok", name: "01. Brief" },
    { kind: "rename", name: "02. Planning", fromId: "c", from: "Planning" },
    { kind: "rename", name: "04. Media Responses", fromId: "b", from: "4. Media Response" },
    { kind: "add", name: "05. Media Plan" },
  ])
  assert.deepEqual(a.extras, ["Old stuff"])
})

test("two candidates is a guess: AV adds instead of renaming either", () => {
  const a = auditCampaign({
    expectedChannelName: "X - krusty012",
    currentName: "X - krusty012",
    hasChannel: true,
    template: ["04. Media Responses"],
    children: [kid("a", "04 Responses old"), kid("b", "04. Responses new")],
  })
  assert.equal(a.channel.rename, false)
  assert.deepEqual(a.folders, [{ kind: "add", name: "04. Media Responses" }])
  assert.deepEqual(a.extras.sort(), ["04 Responses old", "04. Responses new"])
})

test("a folder-only link never offers a channel rename", () => {
  const a = auditCampaign({ expectedChannelName: "X - krusty012", currentName: "Something", hasChannel: false, template: [], children: [] })
  assert.equal(a.channel.rename, false)
})

test("fixesStillValid keeps only what a fresh audit still lists", () => {
  const a = auditCampaign({
    expectedChannelName: "X - krusty012",
    currentName: "X - krusty012",
    hasChannel: true,
    template,
    children: [kid("a", "01. Brief"), kid("b", "Planning")],
  })
  const f = fixesStillValid(a, {
    channelTo: "X - krusty012",
    renames: [
      { fromId: "b", name: "02. planning" },
      { fromId: "a", name: "01. Brief" },
    ],
    adds: ["05. Media Plan", "99. Nope"],
  })
  assert.equal(f.renameChannel, false)
  assert.deepEqual(f.renames.map((r) => r.fromId), ["b"])
  assert.deepEqual(f.adds, ["05. Media Plan"])
  // A rename now paired with another folder than the one shown is dropped.
  assert.deepEqual(fixesStillValid(a, { channelTo: null, renames: [{ fromId: "zz", name: "02. Planning" }], adds: [] }).renames, [])
})

test("the channel is renamed only to the exact name the person saw", () => {
  const a = auditCampaign({ expectedChannelName: "New - krusty012", currentName: "Old", hasChannel: true, template: [], children: [] })
  assert.equal(fixesStillValid(a, { channelTo: "New - krusty012", renames: [], adds: [] }).renameChannel, true)
  assert.equal(fixesStillValid(a, { channelTo: "Older name - krusty012", renames: [], adds: [] }).renameChannel, false)
})

test("words beat numbers: a folder named for another template folder is never renamed by number", () => {
  const a = auditCampaign({
    expectedChannelName: "X",
    currentName: "X",
    hasChannel: true,
    template: ["03. Reports", "04. Creative"],
    children: [kid("a", "03. Creative")],
  })
  assert.deepEqual(a.folders, [
    { kind: "add", name: "03. Reports" },
    { kind: "rename", name: "04. Creative", fromId: "a", from: "03. Creative" },
  ])
})
