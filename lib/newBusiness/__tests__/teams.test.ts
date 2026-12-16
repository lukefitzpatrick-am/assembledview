import assert from "node:assert/strict"
import { test } from "node:test"

import type { GraphWriter } from "@/lib/m365/links/write"
import { ProspectChannelClashError, provisionProspect, type ProspectInput, type ProspectTeamsState } from "../teams"

function deps(channels: { id: string; displayName: string; webUrl: string | null }[] = []) {
  const made: string[] = []
  const saved: ProspectTeamsState[] = []
  const writer: GraphWriter = {
    archiveTeam: async () => {
      throw new Error("never archives Teams")
    },
    unarchiveTeam: async () => {
      throw new Error("never archives Teams")
    },
    teamIsArchived: async () => false,
    createGroup: async () => {
      throw new Error("never makes groups")
    },
    teamFromGroup: async () => {
      throw new Error("never makes Teams")
    },
    driveId: async () => "drive-1",
    copyItem: async () => {
      throw new Error("never copies")
    },
    createChannel: async (_t, name, _d, opts) => {
      made.push(`channel:${name}:${opts?.privateMembers ? `private(${opts.privateMembers.join(",")})` : "standard"}`)
      return { id: "c1", webUrl: "https://teams.microsoft.com/l/channel/c1" }
    },
    siteId: async () => "site-nb",
    ensureFolder: async (_s, parent, name) => {
      made.push(`folder:${parent}/${name}`)
      return { id: parent === "root" ? "root-f" : `f-${name}`, name, webUrl: `https://x/${name}`, driveId: "d", made: name !== "02. Research" }
    },
    addMember: async (_t, email) => {
      if (email.startsWith("bad")) throw new Error("not found")
      made.push(`member:${email}`)
    },
    listChildFolderNames: async () => [],
    listChildren: async () => [],
    downloadFile: async () => ({ name: "f", bytes: new Uint8Array() }),
    uploadNewFile: async (_s, _p, name) => ({ name, webUrl: "" }),
    renameChannel: async () => {
      throw new Error("never renames")
    },
    renameItem: async () => {
      throw new Error("never renames")
    },
    getChannel: async () => {
      throw new Error("never reads channels here")
    },
    archiveChannel: async () => {
      throw new Error("never archives")
    },
    unarchiveChannel: async () => {
      throw new Error("never archives")
    },
    setChannelDescription: async () => {
      throw new Error("never archives")
    },
    rootId: async () => {
      throw new Error("never moves")
    },
    getItemPlace: async () => {
      throw new Error("never moves")
    },
    moveItem: async () => {
      throw new Error("never moves")
    },
    getItem: async () => ({ name: "", webUrl: "" }),
  }
  return { d: { writer, listChannels: async () => channels, saveProgress: async (s: ProspectTeamsState) => void saved.push({ ...s }) }, made, saved }
}

const input: ProspectInput = { channelName: "Chum Bucket", teamId: "t-nb", sitePath: "/sites/NewBusiness", nda: false, people: ["sandy@assembledmedia.com.au"], existing: null }

test("standard: people, channel saved pending first, then its folder and the six pitch folders", async () => {
  const { d, made, saved } = deps()
  const r = await provisionProspect(input, d)
  assert.deepEqual(made.slice(0, 3), ["member:sandy@assembledmedia.com.au", "channel:Chum Bucket:standard", "folder:root/Chum Bucket"])
  assert.equal(made.filter((m) => m.startsWith("folder:root-f/")).length, 6)
  assert.equal(saved[0].channelId, null, "pending row saved before the channel is made")
  assert.deepEqual(r.state, { channelId: "c1", channelWebUrl: "https://teams.microsoft.com/l/channel/c1", folderItemId: "root-f", folderWebUrl: "https://x/Chum Bucket" })
  assert.deepEqual([r.madeFolders, r.reusedFolders], [5, 1])
})

test("NDA: private channel with only the people added, and no folders", async () => {
  const { d, made } = deps()
  const r = await provisionProspect({ ...input, nda: true, people: ["sandy@assembledmedia.com.au", "bad@assembledmedia.com.au"] }, d)
  assert.ok(made.includes("channel:Chum Bucket:private(sandy@assembledmedia.com.au)"))
  assert.equal(made.some((m) => m.startsWith("folder:")), false)
  assert.equal(r.peopleFailed.length, 1)
  await assert.rejects(provisionProspect({ ...input, nda: true, people: ["bad@x"] }, deps().d), /private channel was not made/)
})

test("a same-named channel stops a first run but is adopted on retry; a saved channel is never made twice", async () => {
  const clash = [{ id: "old", displayName: "chum  bucket", webUrl: null }]
  await assert.rejects(provisionProspect(input, deps(clash).d), ProspectChannelClashError)
  const empty = { channelId: null, channelWebUrl: null, folderItemId: null, folderWebUrl: null }
  const retry = deps(clash)
  const r = await provisionProspect({ ...input, existing: empty }, retry.d)
  assert.equal(r.state.channelId, "old")
  assert.equal(retry.made.some((m) => m.startsWith("channel:")), false)
  const again = deps()
  await provisionProspect({ ...input, existing: r.state }, again.d)
  assert.equal(again.made.some((m) => m.startsWith("channel:") || m === "folder:root/Chum Bucket"), false)
})
