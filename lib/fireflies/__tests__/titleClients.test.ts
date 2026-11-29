import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { aliasesForClient, buildTitleClientIndex, matchTitleClients } from "../titleClients.js"

describe("aliasesForClient", () => {
  it("seeds Penfold's alongside the display name", () => {
    const aliases = aliasesForClient("Penfolds", "PENFOLD", [])
    assert.ok(aliases.some((a) => a.toLowerCase().includes("penfold")))
  })
})

describe("buildTitleClientIndex", () => {
  it("collapses group members onto the anchor client", () => {
    const index = buildTitleClientIndex([
      {
        clientId: 201,
        displayName: "BOSS Engineering",
        mbaidentifier: "BOSS",
        aliases: ["BOSS", "Boss Engineering"],
        isAnchor: true,
      },
      {
        clientId: 202,
        displayName: "Boss Automotive",
        mbaidentifier: "BOSS",
        aliases: ["Boss Automotive"],
        isAnchor: false,
      },
    ])
    assert.equal(index.length, 1)
    assert.equal(index[0]!.clientId, 201)
    assert.equal(index[0]!.displayName, "BOSS Engineering")
    assert.ok(index[0]!.phrases.includes("boss automotive"))
  })
})

describe("C-434 fireflies_anchor_name_words", () => {
  const group = [
    {
      clientId: 301,
      displayName: "Acme Retail",
      mbaidentifier: "ACME",
      aliases: [],
      isAnchor: true,
    },
    {
      clientId: 302,
      displayName: "Acme - Self Run Campaigns",
      mbaidentifier: "ACME",
      aliases: ["Acme SRC"],
      isAnchor: false,
    },
  ]

  it("off: sub-client name words are title phrases, as before", () => {
    const index = buildTitleClientIndex(group)
    assert.ok(index[0]!.phrases.includes("campaigns"))
    assert.ok(index[0]!.phrases.includes("run"))
    assert.equal(matchTitleClients("Self run catch-up", index).length, 1)
  })

  it("on: only the anchor adds name words; sub-clients keep full name and aliases", () => {
    const index = buildTitleClientIndex(group, { anchorNameWords: true })
    const phrases = index[0]!.phrases
    for (const word of ["self", "run", "campaigns"]) assert.ok(!phrases.includes(word), word)
    assert.ok(phrases.includes("retail"))
    assert.ok(phrases.includes("acme self run campaigns"))
    assert.ok(phrases.includes("acme src"))
    assert.equal(matchTitleClients("Self run catch-up", index).length, 0)
    assert.equal(matchTitleClients("Acme SRC weekly", index).length, 1)
  })

  it("on: a client with no group keeps its own name words", () => {
    const index = buildTitleClientIndex(
      [{ clientId: 9, displayName: "Boss Engineering", mbaidentifier: null, aliases: [], isAnchor: false }],
      { anchorNameWords: true }
    )
    assert.ok(index[0]!.phrases.includes("engineering"))
  })
})
