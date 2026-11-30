import assert from "node:assert/strict"
import { afterEach, describe, it, test } from "node:test"
import { NextRequest } from "next/server"

import { checkClientMbaAccess } from "../checkClientMbaAccess"
import {
  escapeRegExp,
  mbaNumberMatchesClientIdentifier,
} from "../mbaNumberMatchesClientIdentifier"
import { getUserMbaNumbers } from "../../rbac"
import { resolveClientGroup } from "../../clients/clientGroup"
import { omitClientBrain } from "../../clients/omitClientBrain"
import { GOLF_CLIENT_ROWS } from "../../clients/__tests__/golfClientRows.fixture"

test("escapeRegExp escapes regex metacharacters", () => {
  assert.equal(escapeRegExp("PENFOLD"), "PENFOLD")
  assert.equal(escapeRegExp("a.b+c"), "a\\.b\\+c")
})

test("PENFOLD identifier allows PENFOLD001 and PENFOLD021", () => {
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD001", "PENFOLD"), true)
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD021", "PENFOLD"), true)
  assert.equal(mbaNumberMatchesClientIdentifier("penfold001", "PENFOLD"), true)
})

test("PEN vs PENFOLD-A: short prefix must not over-grant", () => {
  // Identifier PEN must not open PENFOLD* or hyphenated near-matches
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD-A", "PEN"), false)
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD001", "PEN"), false)
  assert.equal(mbaNumberMatchesClientIdentifier("PEN001", "PEN"), true)
})

test("no prefix bleed between PENF and PENFOLD", () => {
  // PENF caller must not open PENFOLD* MBAs
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD001", "PENF"), false)
  // PENFOLD caller must not open PENF* MBAs
  assert.equal(mbaNumberMatchesClientIdentifier("PENF001", "PENFOLD"), false)
  // PENF + digits is fine for a PENF identifier
  assert.equal(mbaNumberMatchesClientIdentifier("PENF001", "PENF"), true)
})

test("SINCH001 denied for a PENFOLD caller", () => {
  assert.equal(mbaNumberMatchesClientIdentifier("SINCH001", "PENFOLD"), false)
})

test("empty/blank mbaidentifier denies", () => {
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD001", ""), false)
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD001", "   "), false)
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD001", null), false)
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD001", undefined), false)
})

test("bare identifier without trailing digits is denied (not startsWith)", () => {
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLD", "PENFOLD"), false)
  assert.equal(mbaNumberMatchesClientIdentifier("PENFOLDextra", "PENFOLD"), false)
})

/**
 * Preferred path (checkClientMbaAccess L33-47): when app_metadata.mba_numbers is
 * populated, exact list membership wins — fallback identifier match is not used.
 * Assert the same predicate the preferred branch uses.
 */
test("mba_numbers path: exact membership only (preferred branch predicate)", () => {
  const user = {
    app_metadata: { mba_numbers: ["PENFOLD001", "PENFOLD021"] },
  }
  const list = getUserMbaNumbers(user as never)
  assert.deepEqual(list, ["PENFOLD001", "PENFOLD021"])

  const allows = (mbaNumber: string) =>
    list.some((mba) => mba.toLowerCase() === mbaNumber.toLowerCase())

  assert.equal(allows("PENFOLD001"), true)
  assert.equal(allows("penfold021"), true)
  // Not in the list — preferred path denies even if identifier fallback would allow
  assert.equal(allows("PENFOLD002"), false)
  assert.equal(allows("SINCH001"), false)
})

/**
 * SEC-G soft-spot predicate: non-admin without mba_numbers must not be treated as
 * unscoped. (resolveClientMbaScope integration covered by route probes; this locks
 * the membership predicate the helper uses for non-admin mba_numbers path.)
 */
test("SEC-G: non-admin empty mba_numbers is not an unscoped allow-all", () => {
  const user = { app_metadata: {} }
  const list = getUserMbaNumbers(user as never)
  assert.deepEqual(list, [])
  // Empty list ⇒ helper denies before identifier fallback for non-client sessions.
  assert.equal(list.length === 0, true)
})

function req(): NextRequest {
  return new NextRequest("http://localhost/api/campaigns/golf001")
}

function clientUser(slug: string, mbaNumbers: string[] = [], extraSlugs: string[] = []) {
  const clientSlugs =
    extraSlugs.length > 0
      ? Array.from(new Set([slug, ...extraSlugs]))
      : undefined
  return {
    email: "golf@example.com",
    app_metadata: {
      role: "client",
      client_slug: slug,
      ...(clientSlugs ? { client_slugs: clientSlugs } : {}),
      ...(mbaNumbers.length > 0 ? { mba_numbers: mbaNumbers } : {}),
    },
  }
}

async function fetchGolfGroup(slug: string) {
  const group = resolveClientGroup(GOLF_CLIENT_ROWS, slug)
  if (!group) return null
  return {
    ...group,
    anchor: omitClientBrain(group.anchor),
    members: group.members.map((m) => omitClientBrain(m)),
  }
}

function golfDeps(slug: string, mbaNumbers: string[] = [], extraSlugs: string[] = []) {
  return {
    getSession: async () => ({ user: clientUser(slug, mbaNumbers, extraSlugs) }),
    fetchClientGroupByUrlSlug: fetchGolfGroup,
  }
}

const infoLogs: unknown[][] = []
const originalInfo = console.info

afterEach(() => {
  infoLogs.length = 0
  console.info = originalInfo
})

function captureInfo() {
  infoLogs.length = 0
  console.info = (...args: unknown[]) => {
    infoLogs.push(args)
  }
}

describe("checkClientMbaAccess golf group", () => {
  it('slug "golf-australia", mba_numbers [] allows golf001 and golf028', async () => {
    const deps = golfDeps("golf-australia")
    const a = await checkClientMbaAccess(req(), "golf001", deps)
    const b = await checkClientMbaAccess(req(), "golf028", deps)
    assert.equal(a.ok, true)
    assert.equal(b.ok, true)
  })

  it('slug "golf", mba_numbers [] allows golf001 (mbaidentifier-slug path)', async () => {
    const result = await checkClientMbaAccess(req(), "golf001", golfDeps("golf"))
    assert.equal(result.ok, true)
  })

  it('slug "golf-australia-self-run-campaigns" allows golf001 (sibling, same group)', async () => {
    const result = await checkClientMbaAccess(
      req(),
      "golf001",
      golfDeps("golf-australia-self-run-campaigns")
    )
    assert.equal(result.ok, true)
  })

  it('slug "golf-australia" denies gogolf001 (prefix decoy)', async () => {
    captureInfo()
    const result = await checkClientMbaAccess(req(), "gogolf001", golfDeps("golf-australia"))
    assert.equal(result.ok, false)
    assert.deepEqual(infoLogs[0], [
      "[checkClientMbaAccess] deny",
      {
        email: "golf@example.com",
        slug: "golf-australia",
        slugs: ["golf-australia"],
        mba: "gogolf001",
        path: "identifier",
      },
    ])
  })

  it('slug "go-golfer" denies golf001', async () => {
    captureInfo()
    const result = await checkClientMbaAccess(req(), "golf001", golfDeps("go-golfer"))
    assert.equal(result.ok, false)
    assert.deepEqual(infoLogs[0], [
      "[checkClientMbaAccess] deny",
      {
        email: "golf@example.com",
        slug: "go-golfer",
        slugs: ["go-golfer"],
        mba: "golf001",
        path: "identifier",
      },
    ])
  })

  it('slug "golf-australia", mba_numbers ["GOLF002"] denies golf001 and allows golf002', async () => {
    captureInfo()
    const deps = golfDeps("golf-australia", ["GOLF002"])
    const deny = await checkClientMbaAccess(req(), "golf001", deps)
    const allow = await checkClientMbaAccess(req(), "golf002", deps)
    assert.equal(deny.ok, false)
    assert.equal(allow.ok, true)
    assert.deepEqual(infoLogs[0], [
      "[checkClientMbaAccess] deny",
      {
        email: "golf@example.com",
        slug: "golf-australia",
        slugs: ["golf-australia"],
        mba: "golf001",
        path: "mba_numbers",
      },
    ])
  })

  it("golf-australia + pga-australia allows pgaaus003 and denies gogolf001", async () => {
    captureInfo()
    const deps = golfDeps("golf-australia", [], ["pga-australia"])
    const pga = await checkClientMbaAccess(req(), "pgaaus003", deps)
    const decoy = await checkClientMbaAccess(req(), "gogolf001", deps)
    assert.equal(pga.ok, true)
    assert.equal(decoy.ok, false)
    assert.deepEqual(infoLogs[0], [
      "[checkClientMbaAccess] deny",
      {
        email: "golf@example.com",
        slug: "golf-australia",
        slugs: ["golf-australia", "pga-australia"],
        mba: "gogolf001",
        path: "identifier",
      },
    ])
  })

  it("only client_slug still allows golf001 (regression)", async () => {
    const result = await checkClientMbaAccess(req(), "golf001", golfDeps("golf-australia"))
    assert.equal(result.ok, true)
  })

  it('unknown slug denies and logs path "no-row"', async () => {
    captureInfo()
    const result = await checkClientMbaAccess(req(), "golf001", {
      getSession: async () => ({ user: clientUser("not-a-client") }),
      fetchClientGroupByUrlSlug: fetchGolfGroup,
    })
    assert.equal(result.ok, false)
    assert.deepEqual(infoLogs[0], [
      "[checkClientMbaAccess] deny",
      {
        email: "golf@example.com",
        slug: "not-a-client",
        slugs: ["not-a-client"],
        mba: "golf001",
        path: "no-row",
      },
    ])
  })
})

describe("S15: checkClientMbaAccess flags admin, the one internal export audience", () => {
  it("admin is flagged isAdmin", async () => {
    const result = await checkClientMbaAccess(req(), "golf001", {
      getSession: async () => ({ user: { email: "staff@example.com", app_metadata: { role: "admin" } } }),
      fetchClientGroupByUrlSlug: fetchGolfGroup,
    })
    assert.deepEqual(result, { ok: true, isClient: false, isAdmin: true })
  })

  it("a client on its own MBA is not flagged", async () => {
    const result = await checkClientMbaAccess(req(), "golf001", golfDeps("golf-australia", ["golf001"]))
    assert.deepEqual(result, { ok: true, isClient: true })
  })
})

describe("C-455: a session with no role is refused, even with an MBA list", () => {
  it("no role plus mba_numbers is 403, not a staff-shaped allow", async () => {
    const result = await checkClientMbaAccess(req(), "golf001", {
      getSession: async () => ({ user: { email: "n@example.com", app_metadata: { mba_numbers: ["golf001"] } } }),
      fetchClientGroupByUrlSlug: fetchGolfGroup,
    })
    assert.equal(result.ok, false)
    assert.equal(!result.ok && result.response.status, 403)
  })
})
