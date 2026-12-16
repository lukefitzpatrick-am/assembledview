import assert from "node:assert/strict"
import test from "node:test"

import { ChannelClashError, provisionCampaign, type CampaignLinkState, type ProvisionDeps } from "../provision"
import type { GraphWriter } from "../write"

function deps(over: Partial<GraphWriter> = {}, channels: { id: string; displayName: string; webUrl: string | null }[] = []) {
  const made: string[] = []
  const saved: CampaignLinkState[] = []
  const followed: string[] = []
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
    createChannel: async (_t, name) => {
      made.push(`channel:${name}`)
      return { id: "c1", webUrl: "https://teams.microsoft.com/l/channel/c1" }
    },
    siteId: async () => "site-1",
    ensureFolder: async (_s, parent, name) => {
      made.push(`folder:${parent}/${name}`)
      return { id: parent === "root" ? "root-f" : `f-${name}`, name, webUrl: `https://x/${name}`, driveId: "d", made: name !== "02. Planning" }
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
    ...over,
  }
  const d: ProvisionDeps = {
    writer,
    listChannels: async () => channels,
    saveProgress: async (s) => {
      saved.push({ ...s })
    },
    follow: async (e) => {
      followed.push(e)
    },
    log: async () => {},
  }
  return { d, made, saved, followed }
}

const input = {
  mba: "krusty012",
  campaignName: "Patty Launch",
  client: { code: "krusty", teamId: "t1", sitePath: "/sites/cli-krusty" },
  folders: ["01. Brief", "02. Planning"],
  people: ["sam@assembledmedia.com.au", "bad@assembledmedia.com.au"],
  existing: null,
}

test("makes the channel, its folder, the template folders and adds the team, saving after each made thing", async () => {
  const { d, made, saved, followed } = deps()
  const r = await provisionCampaign(input, d)
  assert.deepEqual(made, [
    "channel:Patty Launch - krusty012",
    "folder:root/Patty Launch - krusty012",
    "folder:root-f/01. Brief",
    "folder:root-f/02. Planning",
    "member:sam@assembledmedia.com.au",
  ])
  assert.equal(r.madeFolders, 1)
  assert.equal(r.reusedFolders, 1)
  assert.deepEqual(r.peopleAdded, ["sam@assembledmedia.com.au"])
  assert.equal(r.peopleFailed[0].email, "bad@assembledmedia.com.au")
  assert.deepEqual(followed, ["sam@assembledmedia.com.au"])
  assert.equal(saved.length, 3)
  assert.equal(saved[0].channelId, null, "row claimed before the channel is made")
  assert.equal(saved[2].itemId, "root-f")
})

test("a channel of the same name in the Team stops it before anything is made", async () => {
  const { d, made, saved } = deps({}, [{ id: "x", displayName: "patty launch - KRUSTY012", webUrl: null }])
  await assert.rejects(provisionCampaign(input, d), ChannelClashError)
  assert.deepEqual(made, [])
  assert.equal(saved.length, 0, "no row claimed for a name already taken")
})

test("a run that made the channel but died before saving its id adopts it on retry", async () => {
  const { d, made, saved } = deps({}, [{ id: "c9", displayName: "Patty Launch - krusty012", webUrl: "https://teams.microsoft.com/l/channel/c9" }])
  const existing: CampaignLinkState = { channelId: null, channelWebUrl: null, itemId: null, driveId: null, webUrl: null, name: "Patty Launch - krusty012" }
  const r = await provisionCampaign({ ...input, existing, people: [] }, d)
  assert.ok(!made.some((m) => m.startsWith("channel:")))
  assert.equal(r.state.channelId, "c9")
  assert.equal(saved[0].channelId, "c9")
})

test("a retry after a failure finishes the job without a second channel", async () => {
  const { d, made } = deps()
  const existing: CampaignLinkState = { channelId: "c1", channelWebUrl: "https://teams.microsoft.com/l/channel/c1", itemId: null, driveId: null, webUrl: null, name: "Patty Launch - krusty012" }
  await provisionCampaign({ ...input, existing, people: [] }, d)
  assert.ok(!made.some((m) => m.startsWith("channel:")))
  assert.ok(made.includes("folder:root/Patty Launch - krusty012"))
})
