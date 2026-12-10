import assert from "node:assert/strict"
import test from "node:test"

import { campaignLinksByMba, teamsStateOf } from "../listRows"
import { suggestedCampaignName } from "../validate"
import { missingTemplateFolders } from "@/lib/m365/links/folderTemplate"

test("missingTemplateFolders: exact names any case; a near miss counts as missing", () => {
  const template = ["01. Brief", "02. Media Plan", "04. Media Responses"]
  assert.deepEqual(missingTemplateFolders(template, ["01. brief ", "04. Media Response", "zz old"]), ["02. Media Plan", "04. Media Responses"])
  assert.deepEqual(missingTemplateFolders(template, template), [])
})

test("suggestedCampaignName drops a trailing ' - something' only", () => {
  assert.equal(suggestedCampaignName("Patty Launch - krusty012"), "Patty Launch")
  assert.equal(suggestedCampaignName("Summer - Sale - Q3"), "Summer - Sale")
  assert.equal(suggestedCampaignName("Brand-new launch"), "Brand-new launch")
  assert.equal(suggestedCampaignName(" - x"), "- x")
})

test("Teams state per campaign row from one list of links", () => {
  const byMba = campaignLinksByMba([
    { recordType: "campaign", recordKey: "KRUSTY012", webUrl: "https://x", channelWebUrl: null },
    { recordType: "campaign", recordKey: "krusty013", status: "failed", webUrl: "https://x", channelWebUrl: null },
    { recordType: "campaign", recordKey: "krusty014", status: "pending", webUrl: "https://x", channelWebUrl: null },
    { recordType: "client", recordKey: "krusty", webUrl: "https://x", channelWebUrl: null },
    { recordType: "not_a_campaign", recordKey: "item-1", webUrl: "https://x", channelWebUrl: null },
  ])
  assert.equal(teamsStateOf(byMba, "krusty012"), "ready")
  assert.equal(teamsStateOf(byMba, "krusty013"), "failed")
  assert.equal(teamsStateOf(byMba, "Krusty014"), "pending")
  assert.equal(teamsStateOf(byMba, "krusty015"), "none")
  assert.equal(teamsStateOf(byMba, "krusty"), "none")
})

test("folderInClientSpace: a campaign folder must be in its own client's Team and site", async () => {
  const { folderInClientSpace } = await import("@/lib/m365/links/personLink")
  const client = { teamId: "team-a", webUrl: "https://x.sharepoint.com/sites/cli-krusty" }
  assert.equal(folderInClientSpace({ teamId: "team-a", webUrl: "https://x.sharepoint.com/sites/cli-krusty/Shared%20Documents/Patty" }, client), null)
  assert.equal(folderInClientSpace({ teamId: null, webUrl: "https://x.sharepoint.com/sites/CLI-KRUSTY/x" }, client), null)
  assert.match(folderInClientSpace({ teamId: "team-b", webUrl: "https://x.sharepoint.com/sites/cli-krusty/x" }, client) ?? "", /another client's Team/)
  assert.match(folderInClientSpace({ teamId: "team-a", webUrl: "https://x.sharepoint.com/sites/cli-golf/x" }, client) ?? "", /another client's site/)
  assert.match(folderInClientSpace({ teamId: "team-a", webUrl: "https://x.sharepoint.com/sites/cli-krusty/x" }, null) ?? "", /Link the client first/)
})
