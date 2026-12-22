/** zz Previous Campaigns rule (Q490 to Q499): what moves, what is skipped, and Move back, with fake Graph and database. */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

const db = { selects: [] as unknown[][], inserts: [] as unknown[], updates: [] as unknown[] }

function chain(kind: "select" | "insert" | "update"): unknown {
  const c: unknown = new Proxy(function () {}, {
    get(_t, p) {
      if (p === "then") {
        const rows = kind === "select" ? (db.selects.shift() ?? []) : kind === "insert" ? [{ id: 77 }] : []
        return (resolve: (v: unknown) => void) => resolve(rows)
      }
      if (p === "values") return (v: unknown) => (db.inserts.push(v), c)
      if (p === "set") return (v: unknown) => (db.updates.push(v), c)
      return () => c
    },
  })
  return c
}

const fakeDb = { select: () => chain("select"), insert: () => chain("insert"), update: () => chain("update"), transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(fakeDb) }
vi.mock("@/db", () => ({ getDb: () => fakeDb }))
vi.mock("@/lib/db/markers", () => ({ isMarkerApplied: async () => true }))
vi.mock("@/lib/dates/melbourne", () => ({ getMelbourneTodayISO: () => "2026-12-15" }))
const logs: string[] = []
vi.mock("@/lib/m365/links/campaignFolders.server", () => ({ log: async (id: string, _a: string, action: string, outcome: string) => void logs.push(`${id}:${action}:${outcome}`) }))

type Call = string
const graph = {
  calls: [] as Call[],
  channels: [] as { id: string; displayName: string }[],
  membership: "standard",
  archived: false,
  place: { name: "BOSS FY27 Agriculture Annual Campaign - BOSS009", webUrl: "https://x/root/c", parentId: "root-id", parentPath: "/drive/root:" },
  fyChildren: [] as string[],
  rootChildren: [] as string[],
  archiveFails: false,
  description: "BOSS FY27 Agriculture Annual Campaign  |  MBA BOSS009  |  status: cancelled",
  renameFails: false,
  /** Reads that still show the old archive state, as Teams does for a few seconds after an archive. */
  lag: 0,
}
const writer = {
  siteId: async () => "site-1",
  rootId: async () => "root-id",
  createChannel: async (_t: string, name: string) => (graph.calls.push(`createChannel:${name}`), { id: "zz-ch", webUrl: null }),
  ensureFolder: async (_s: string, parent: string, name: string) => (graph.calls.push(`ensure:${parent}/${name}`), { id: name === "FY27" ? "fy27" : "zz-id", name, webUrl: "", driveId: "d", made: false }),
  getChannel: async () => {
    const stale = graph.lag > 0
    if (stale) graph.lag--
    return { displayName: "x", membershipType: graph.membership, isArchived: stale ? !graph.archived : graph.archived, description: graph.description }
  },
  setChannelDescription: async (_t: string, c: string, d: string) => {
    graph.calls.push(`describe:${c}:${d}`)
    graph.description = d
  },
  getItemPlace: async (_s: string, id: string) => (id === "zz-id" ? { name: "zz", webUrl: "", parentId: "root-id", parentPath: "/drive/root:" } : graph.place),
  listChildFolderNames: async (_s: string, parent: string) => (parent === "root-id" ? graph.rootChildren : graph.fyChildren),
  moveItem: async (_s: string, id: string, to: string) => (graph.calls.push(`move:${id}->${to}`), { webUrl: `https://x/${to}/c` }),
  archiveChannel: async (_t: string, c: string) => {
    graph.calls.push(`archive:${c}`)
    if (graph.archiveFails) throw new Error("Channel has no owner.")
    graph.archived = true
  },
  renameChannel: async (_t: string, c: string, name: string) => {
    if (graph.renameFails) throw new Error("Microsoft is busy.")
    graph.calls.push(`renameChannel:${c}:${name}`)
  },
  getItem: async () => ({ name: graph.place.name, webUrl: graph.place.webUrl }),
  unarchiveChannel: async (_t: string, c: string) => {
    graph.calls.push(`unarchive:${c}`)
    graph.archived = false
  },
}
const reader = { listChannels: async () => graph.channels }
vi.mock("@/lib/m365/links/create.server", () => ({ missingWriteEnv: () => [], provisioningClients: () => ({ reader, writer }) }))

const { runPreviousCampaigns, moveBack, plainMoveError } = await import("../previousCampaigns.server")

const campaign = (over: Record<string, unknown> = {}) => ({
  mba: "BOSS009",
  campaignName: "BOSS FY27 Agriculture Annual Campaign",
  clientCode: "boss",
  status: "cancelled",
  publishedStart: "2026-07-01",
  publishedEnd: "2027-06-30",
  masterStart: null,
  teamId: "team-boss",
  channelId: "ch-9",
  itemId: "item-9",
  webUrl: "https://assembledmedia.sharepoint.com/sites/cli-boss/Shared Documents/BOSS009",
  linkStatus: "ready",
  linkId: 9,
  linkName: "BOSS FY27 Agriculture Annual Campaign - BOSS009",
  ...over,
})

/** rollout clients, then linked campaigns, latest moves and last move tries (move list), linked campaigns and latest moves (rename list), then moves whose archive failed */
function queue(campaigns: unknown[], moves: unknown[] = [], retry: unknown[] = [], tries: unknown[] = []) {
  db.selects.push([{ clientCode: "boss", turnedOnBy: "luke", turnedOnAt: "2026-12-15" }], campaigns)
  if (campaigns.length) db.selects.push(moves, tries)
  db.selects.push(campaigns)
  if (campaigns.length) db.selects.push(moves)
  db.selects.push(retry)
}

beforeEach(() => {
  db.selects = []
  db.inserts = []
  db.updates = []
  logs.length = 0
  Object.assign(graph, {
    calls: [],
    channels: [
      { id: "ch-9", displayName: "BOSS FY27 Agriculture Annual Campaign - BOSS009" },
      { id: "zz-ch", displayName: "zz Previous Campaigns" },
    ],
    membership: "standard",
    archived: false,
    fyChildren: [],
    rootChildren: [],
    archiveFails: false,
    renameFails: false,
    description: "BOSS FY27 Agriculture Annual Campaign  |  MBA BOSS009  |  status: cancelled",
    lag: 0,
    place: { name: "BOSS FY27 Agriculture Annual Campaign - BOSS009", webUrl: "https://x/root/c", parentId: "root-id", parentPath: "/drive/root:" },
  })
})

describe("daily rule", () => {
  it("moves a cancelled campaign into zz Previous Campaigns / FY of its start, archives the channel and points the link at the new place", async () => {
    queue([campaign()])
    const out = await runPreviousCampaigns()
    expect("ok" in out).toBe(false)
    if ("ok" in out) return
    expect(out.moved).toEqual([{ mba: "BOSS009", clientCode: "boss", to: "zz Previous Campaigns/FY27/BOSS FY27 Agriculture Annual Campaign - BOSS009", archived: true, error: undefined }])
    expect(graph.calls).toEqual(["ensure:root/zz Previous Campaigns", "ensure:zz-id/FY27", "move:item-9->fy27", "describe:ch-9:Archived to zz Previous Campaigns / FY27  |  BOSS FY27 Agriculture Annual Campaign  |  MBA BOSS009  |  status: cancelled", "archive:ch-9"])
    expect(db.inserts[0]).toMatchObject({ mbaNumber: "BOSS009", reason: "cancelled", fy: "FY27", fromParentId: "root-id", toParentId: "fy27", movedBy: "daily rule" })
    expect(db.updates).toContainEqual(expect.objectContaining({ webUrl: "https://x/fy27/c" }))
    expect(db.updates).toContainEqual({ channelArchived: true, lastError: null })
  })

  it("makes the zz Previous Campaigns channel when the client has none (Q497)", async () => {
    graph.channels = [{ id: "ch-9", displayName: "BOSS FY27 Agriculture Annual Campaign - BOSS009" }]
    queue([campaign()])
    await runPreviousCampaigns()
    expect(graph.calls[0]).toBe("createChannel:zz Previous Campaigns")
  })

  it("leaves alone a campaign that is live, or ended less than 3 months ago", async () => {
    queue([campaign({ status: "booked", publishedEnd: "2026-09-16" }), campaign({ mba: "BOSS005", status: "booked", publishedEnd: null })])
    const out = await runPreviousCampaigns()
    expect(graph.calls).toEqual([])
    expect(out).toEqual({ renamed: [], moved: [], skipped: [], left: 0 })
  })

  it('renames the channel "zz - name - mba" 3 months after its published end, and points the link at the folder (Q911-913)', async () => {
    graph.place = { ...graph.place, webUrl: "https://x/root/c2" }
    queue([campaign({ status: "booked", publishedEnd: "2026-09-14" })])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(out.renamed).toEqual([{ mba: "BOSS009", clientCode: "boss", from: "BOSS FY27 Agriculture Annual Campaign - BOSS009", to: "zz - BOSS FY27 Agriculture Annual Campai - BOSS009" }])
    expect(out.moved).toEqual([])
    expect(graph.calls).toEqual(["renameChannel:ch-9:zz - BOSS FY27 Agriculture Annual Campai - BOSS009"])
    expect(db.updates).toContainEqual(expect.objectContaining({ name: "BOSS FY27 Agriculture Annual Campaign - BOSS009", webUrl: "https://x/root/c2" }))
    expect(logs).toContain("BOSS009:channel_zz_renamed:success")
  })

  it("renames first and moves on a later run when a campaign is due both (Q907 a)", async () => {
    queue([campaign({ status: "booked", publishedEnd: "2026-06-01", publishedStart: "2026-02-01" })])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(out.renamed).toHaveLength(1)
    expect(out.moved).toEqual([])
    expect(out.skipped[0].why).toMatch(/moves on the next run/)
  })

  it("never moves a campaign before its rename when Microsoft failed the rename", async () => {
    graph.renameFails = true
    queue([campaign({ status: "booked", publishedEnd: "2026-06-01", publishedStart: "2026-02-01" })])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(graph.calls).toEqual([])
    expect(out.moved).toEqual([])
    expect(out.skipped.map((x) => x.why)).toEqual(["Microsoft is busy.", expect.stringMatching(/zz name first/)])
  })

  it("moves one that ended more than 6 months ago once its channel and folder carry the zz name (Q492, Q907)", async () => {
    const zz = "zz - BOSS FY27 Agriculture Annual Campaign - BOSS009"
    graph.channels[0].displayName = zz
    graph.place = { ...graph.place, name: zz }
    queue([campaign({ status: "booked", publishedEnd: "2026-06-01", publishedStart: "2026-02-01", linkName: zz })])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(out.renamed).toEqual([])
    expect(out.moved[0].to).toBe(`zz Previous Campaigns/FY26/${zz}`)
    expect(db.inserts[0]).toMatchObject({ reason: "ended", fy: "FY26" })
  })

  it("only refreshes the link when the channel already has its zz name, and says so while Teams hasn't renamed the folder", async () => {
    graph.channels[0].displayName = "zz - BOSS FY27 Agriculture Annual Campaign - BOSS009"
    queue([campaign({ status: "booked", publishedEnd: "2026-09-01" })])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(graph.calls).toEqual([])
    expect(out.renamed).toEqual([])
    expect(out.skipped[0].why).toMatch(/folder is still/)
  })

  it("does not rename an archived channel", async () => {
    graph.archived = true
    queue([campaign({ status: "booked", publishedEnd: "2026-09-01" })])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(graph.calls).toEqual([])
    expect(out.skipped[0].why).toMatch(/archived/)
  })

  it.each([
    ["a private channel", () => (graph.membership = "private"), /private channel/],
    ["two channels for one campaign", () => graph.channels.push({ id: "ch-x", displayName: "Old - \tBOSS009" }), /2 channels end in BOSS009/],
    ["a folder of that name already in the FY folder", () => (graph.fyChildren = ["boss fy27 agriculture annual campaign - boss009"]), /already in zz Previous Campaigns\/FY27/],
    ["a folder someone moved elsewhere", () => (graph.place = { ...graph.place, parentId: "other", parentPath: "/drive/root:/General" }), /isn't at the top of the library/],
    ["a link to another campaign's channel", () => (graph.channels[0].id = "ch-other"), /linked channel isn't the one named for BOSS009/],
    ["a link to a folder not named for the campaign", () => (graph.place = { ...graph.place, name: "General" }), /linked folder "General" isn't named for BOSS009/],
  ])("skips %s and moves nothing (Q497)", async (_name, arrange, why) => {
    arrange()
    queue([campaign()])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(out.moved).toEqual([])
    expect(out.skipped[0].why).toMatch(why)
    expect(graph.calls.filter((c) => c.startsWith("move") || c.startsWith("archive"))).toEqual([])
    expect(db.inserts).toEqual([])
  })

  it("skips a campaign with no channel or no start date", async () => {
    queue([campaign({ channelId: null }), campaign({ mba: "BOSS003", publishedStart: null, masterStart: null })])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(out.skipped.map((s) => s.why)).toEqual([expect.stringMatching(/No start date/), expect.stringMatching(/No channel/)])
  })

  it("keeps the move when the archive fails, records why, and retries the archive next run", async () => {
    graph.archiveFails = true
    queue([campaign()])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(out.moved[0]).toMatchObject({ archived: false, error: expect.stringMatching(/channel not archived: Channel has no owner/) })
    expect(db.updates).toContainEqual({ lastError: expect.stringMatching(/no owner/) })

    graph.calls = []
    graph.archiveFails = false
    const failed = { id: 5, mbaNumber: "BOSS009", undoneAt: null, channelArchived: false, teamId: "team-boss", channelId: "ch-9", fy: "FY27" }
    queue([campaign()], [failed], [failed])
    await runPreviousCampaigns()
    expect(graph.calls.filter((c) => !c.startsWith("describe"))).toEqual(["archive:ch-9"])
    expect(graph.description).toMatch(/^Archived to zz Previous Campaigns \/ FY27  \|  BOSS FY27/)
  })

  it("stops retrying a folder SharePoint refused for a hold, until a person moves it (C-831)", async () => {
    const hold = plainMoveError("accessDenied: Request was cancelled by event received")
    queue([campaign()], [], [], [{ mba: "BOSS009", outcome: "failure", error: hold }])
    const out = await runPreviousCampaigns()
    expect(graph.calls.filter((c) => c.startsWith("move:"))).toEqual([])
    expect(out).toMatchObject({ moved: [], skipped: [{ mba: "BOSS009", why: expect.stringContaining("on hold") }] })
  })

  it("leaves alone a campaign a person moved back (Q496)", async () => {
    queue([campaign()], [{ id: 5, mbaNumber: "BOSS009", undoneAt: "2026-12-16T01:00:00Z", undoneByEmail: "luke@x", channelArchived: true }])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(graph.calls).toEqual([])
    expect(out.skipped[0].why).toMatch(/Moved back by luke@x on 2026-12-16/)
  })
})

describe("daily limit and retries", () => {
  it("counts only real moves toward the limit, so campaigns skipped every day never block the rest", async () => {
    graph.channels.push(
      { id: "ch-1", displayName: "A - BOSS001" },
      { id: "ch-2", displayName: "B - BOSS002" },
      { id: "ch-9b", displayName: "C - BOSS003" },
    )
    queue([
      campaign({ mba: "BOSS001", channelId: null }),
      campaign({ mba: "BOSS002", publishedStart: null }),
      campaign({ mba: "BOSS009" }),
      campaign({ mba: "BOSS003", channelId: "ch-9b" }),
      campaign({ mba: "BOSS010" }),
    ])
    const out = await runPreviousCampaigns(undefined, 1)
    if ("ok" in out) throw new Error("not ready")
    expect(out.skipped.map((s) => s.mba)).toEqual(["BOSS001", "BOSS002", "BOSS003"])
    expect(out.moved.map((m) => m.mba)).toEqual(["BOSS009"])
    expect(out.left).toBe(1)
  })

  it("records a folder already in the FY folder (moved by hand, or a save that failed after the move) without moving it again", async () => {
    graph.place = { ...graph.place, parentId: "fy27", parentPath: "/drive/root:/zz Previous Campaigns/FY27" }
    queue([campaign()])
    const out = await runPreviousCampaigns()
    if ("ok" in out) throw new Error("not ready")
    expect(out.moved).toHaveLength(1)
    expect(graph.calls.filter((c) => c.startsWith("move"))).toEqual([])
    expect(db.inserts[0]).toMatchObject({ fromParentId: "root-id", toParentId: "fy27" })
  })
})

describe("Move back", () => {
  const moved = { id: 5, mbaNumber: "BOSS009", sitePath: "/sites/cli-boss", itemId: "item-9", teamId: "team-boss", channelId: "ch-9", fromParentId: "root-id", toParentId: "fy27", fromWebUrl: "https://x/root/c", undoneAt: null }

  it("puts the folder back at the top and unarchives the channel", async () => {
    graph.place = { ...graph.place, parentId: "fy27", parentPath: "/drive/root:/zz Previous Campaigns/FY27" }
    graph.archived = true
    graph.description = "Archived to zz Previous Campaigns / FY27  |  BOSS FY27 Agriculture Annual Campaign  |  MBA BOSS009"
    db.selects.push([moved])
    const out = await moveBack("boss009", "luke@x")
    expect(out).toEqual({ ok: true, unarchived: true })
    expect(graph.calls).toEqual(["move:item-9->root-id", "unarchive:ch-9", "describe:ch-9:BOSS FY27 Agriculture Annual Campaign  |  MBA BOSS009"])
    expect(db.updates).toContainEqual(expect.objectContaining({ undoneByEmail: "luke@x" }))
  })

  it("refuses when Teams made an empty folder of the same name at the top", async () => {
    graph.place = { ...graph.place, parentId: "fy27" }
    graph.rootChildren = ["BOSS FY27 Agriculture Annual Campaign - BOSS009"]
    db.selects.push([moved])
    const out = await moveBack("boss009", "luke@x")
    expect(out).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/already at the top of the library/) })
    expect(graph.calls).toEqual([])
  })

  it("finishes the save when an earlier Move back already moved the folder", async () => {
    graph.place = { ...graph.place, parentId: "root-id" }
    db.selects.push([moved])
    expect(await moveBack("boss009", "luke@x")).toEqual({ ok: true, unarchived: true })
    expect(graph.calls.filter((c) => c.startsWith("move"))).toEqual([])
    expect(db.updates).toContainEqual(expect.objectContaining({ undoneByEmail: "luke@x" }))
  })

  it("waits for an archive Teams has not finished yet, then unarchives (Move back pressed straight after Move now)", async () => {
    graph.place = { ...graph.place, parentId: "fy27" }
    graph.archived = true
    graph.lag = 2
    db.selects.push([moved])
    expect(await moveBack("boss009", "luke@x")).toEqual({ ok: true, unarchived: true })
    expect(graph.calls).toContain("unarchive:ch-9")
    expect(graph.archived).toBe(false)
  })

  it("says so when Teams still shows the channel archived", async () => {
    graph.place = { ...graph.place, parentId: "fy27" }
    graph.archived = true
    db.selects.push([moved])
    writer.unarchiveChannel = async () => void graph.calls.push("unarchive:stuck")
    const out = await moveBack("boss009", "luke@x")
    writer.unarchiveChannel = async (_t: string, c: string) => {
      graph.calls.push(`unarchive:${c}`)
      graph.archived = false
    }
    expect(out).toMatchObject({ ok: true, unarchived: false, error: expect.stringMatching(/still archived/) })
  })

  it("refuses when the folder was moved again by hand", async () => {
    graph.place = { ...graph.place, parentId: "somewhere" }
    db.selects.push([moved])
    expect(await moveBack("boss009", "luke@x")).toMatchObject({ ok: false, status: 409 })
    expect(graph.calls).toEqual([])
  })
})

describe("plain move errors", () => {
  it("says a held folder is on hold and that nothing changed (BOSS008)", () => {
    const raw = "Microsoft said 403 reading moving the folder: accessDenied, Request was cancelled by event received. If attempting to delete a non-empty folder, it's possible that it's on hold"
    expect(plainMoveError(raw)).toMatch(/on hold.*Nothing was changed/)
    expect(plainMoveError("Microsoft said 409: nameAlreadyExists")).toBe("Microsoft said 409: nameAlreadyExists")
  })
})
