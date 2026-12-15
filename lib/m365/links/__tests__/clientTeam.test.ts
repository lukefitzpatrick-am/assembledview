import assert from "node:assert/strict"
import test from "node:test"

import { cleanTeamName, createClientTeamWith, GRANT_LINE, type ClientTeamDeps, type SiteAccess } from "../clientTeam"
import { GraphReadError } from "../graph"

function deps(over: Partial<ClientTeamDeps> & { access?: SiteAccess[]; teamErrors?: Error[]; remembered?: string | null; link?: { teamId: string; webUrl: string } | null } = {}) {
  const calls: string[] = []
  const access = [...(over.access ?? ["site_pending", "needs_grant"])]
  const teamErrors = [...(over.teamErrors ?? [])]
  const d: ClientTeamDeps = {
    writer: {
      createGroup: async (g) => {
        calls.push(`group:${g.mailNickname}:${g.isPublic ? "public" : "private"}:${g.owners.join(",")}|${g.members.join(",")}`)
        return "g1"
      },
      teamFromGroup: async (id) => {
        const e = teamErrors.shift()
        calls.push(`team:${id}${e ? ":err" : ""}`)
        if (e) throw e
      },
    },
    sharepointHost: "x.sharepoint.com",
    siteAccess: async () => access.shift() ?? "needs_grant",
    existingLink: async () => over.link ?? null,
    rememberedGroup: async () => over.remembered ?? null,
    rememberGroup: async (_c, id) => {
      calls.push(`remember:${id}`)
    },
    saveLink: async (code, teamId, name, url) => {
      calls.push(`save:${code}:${teamId}:${name}:${url}`)
      return true
    },
    log: async (_c, action, outcome) => {
      calls.push(`log:${action}:${outcome}`)
    },
    wait: async () => {},
    ...over,
  }
  return { d, calls }
}

const input = { code: "Krusty", displayName: "Krusty Krab-krusty", ownerEmails: ["luke@assembledmedia.com.au"], memberEmails: ["sam@assembledmedia.com.au", "LUKE@assembledmedia.com.au"], actor: "luke" }

test("makes the group as cli-<code>, then the Team, then saves the link", async () => {
  const { d, calls } = deps()
  const r = await createClientTeamWith(d, input)
  assert.deepEqual(r, { ok: true, teamId: "g1", siteUrl: "https://x.sharepoint.com/sites/cli-krusty", webUrl: "https://x.sharepoint.com/sites/cli-krusty", already: false, access: "needs_grant", grantLine: GRANT_LINE })
  assert.deepEqual(calls, [
    "group:cli-krusty:private:luke@assembledmedia.com.au|sam@assembledmedia.com.au",
    "remember:g1",
    "team:g1",
    "log:client_team_made:success",
    "save:krusty:g1:Krusty Krab-krusty:https://x.sharepoint.com/sites/cli-krusty",
  ])
})

test("an existing link is returned, nothing is made", async () => {
  const { d, calls } = deps({ link: { teamId: "t9", webUrl: "https://x/sites/cli-krusty" }, access: ["ready"] })
  const r = await createClientTeamWith(d, input)
  assert.equal(r.ok && r.already, true)
  assert.equal(r.ok && r.grantLine, null)
  assert.deepEqual(calls, [])
})

test("a remembered group is reused, never a second group", async () => {
  const { d, calls } = deps({ remembered: "g0", access: ["site_pending"] })
  const r = await createClientTeamWith(d, input)
  assert.equal(r.ok && r.teamId, "g0")
  assert.equal(r.ok && r.access, "site_pending")
  assert.ok(!calls.some((c) => c.startsWith("group:")))
})

test("a site that already exists stops the make", async () => {
  const { d, calls } = deps({ access: ["needs_grant"] })
  const r = await createClientTeamWith(d, input)
  assert.equal(r.ok, false)
  assert.equal(!r.ok && r.status, 409)
  assert.deepEqual(calls, [])
})

test("a group not ready yet retries, then asks to press again", async () => {
  const early = () => new GraphReadError(404, "not found")
  const { d, calls } = deps({ teamErrors: [early(), early(), early()] })
  const r = await createClientTeamWith(d, input)
  assert.equal(!r.ok && r.status, 409)
  assert.equal(calls.filter((c) => c.startsWith("team:")).length, 3)
  assert.ok(!calls.some((c) => c.startsWith("save:")))

  const second = deps({ teamErrors: [early()] })
  const ok = await createClientTeamWith(second.d, input)
  assert.equal(ok.ok, true)
})

test("refuses no owner and outside addresses before Microsoft is called", async () => {
  const { d, calls } = deps()
  assert.equal((await createClientTeamWith(d, { ...input, ownerEmails: [] })).ok, false)
  const r = await createClientTeamWith(d, { ...input, memberEmails: ["x@gmail.com"] })
  assert.equal(!r.ok && r.error.includes("x@gmail.com"), true)
  assert.deepEqual(calls, [])
})

test("cleanTeamName drops characters Teams refuses", () => {
  assert.equal(cleanTeamName("  A&B: Co/Pty  "), "A B Co Pty")
})

test("a lost group memory stops the press before the Team is made", async () => {
  const { d, calls } = deps({
    rememberGroup: async () => {
      throw new Error("db down")
    },
  })
  await assert.rejects(createClientTeamWith(d, input), /db down/)
  assert.ok(!calls.some((c) => c.startsWith("team:")))
})

test("other Microsoft errors pass through, and more than 20 people is refused", async () => {
  const { d } = deps({ teamErrors: [new GraphReadError(403, "denied")] })
  await assert.rejects(createClientTeamWith(d, input), /denied/)
  const many = Array.from({ length: 20 }, (_, i) => `p${i}@assembledmedia.com.au`)
  const r = await createClientTeamWith(deps().d, { ...input, memberEmails: many })
  assert.equal(!r.ok && r.status, 400)
})

test("a link that can't be saved falls back to the link someone else saved", async () => {
  let n = 0
  const { d } = deps({
    saveLink: async () => false,
    existingLink: async () => (n++ === 0 ? null : { teamId: "g1", webUrl: "https://x/sites/cli-krusty" }),
  })
  const r = await createClientTeamWith(d, input)
  assert.equal(r.ok && r.already, true)
})

test("the public option makes a public group", async () => {
  const { d, calls } = deps()
  await createClientTeamWith(d, { ...input, isPublic: true })
  assert.ok(calls[0].startsWith("group:cli-krusty:public:"))
})
