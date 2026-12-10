import assert from "node:assert/strict"
import test from "node:test"

import { parseCampaignPrefill, pickPrefillFile, prefillFileProblem, PREFILL_MAX_BYTES } from "../avaPrefill"

test("parseCampaignPrefill keeps only fields the screen would accept", () => {
  assert.deepEqual(parseCampaignPrefill({ campaign_name: "  Patty   Launch ", start: "2027-02-01", end: "2027-03-31", budget: 50000.456 }), {
    campaignName: "Patty Launch",
    start: "2027-02-01",
    end: "2027-03-31",
    budget: "50000.46",
  })
  assert.deepEqual(parseCampaignPrefill({ campaign_name: "Bad/Name", start: "2027-02-30", end: "2027-01-01", budget: -5 }), { end: "2027-01-01" })
  assert.deepEqual(parseCampaignPrefill({ start: "2027-03-01", end: "2027-02-01" }), { start: "2027-03-01" })
  assert.deepEqual(parseCampaignPrefill(null), {})
  assert.deepEqual(parseCampaignPrefill({ budget: "50000" }), {})
})

test("prefillFileProblem and pickPrefillFile", () => {
  assert.equal(prefillFileProblem("brief.pdf", 1000), null)
  assert.equal(prefillFileProblem("brief.JPG", 1000), null)
  assert.match(prefillFileProblem("brief.msg", 1000) ?? "", /can't read \.msg/)
  assert.match(prefillFileProblem("brief.pdf", PREFILL_MAX_BYTES + 1) ?? "", /over 4 MB/)
  const files = [{ name: "a.pdf", size: 10 }, { name: "b.docx", size: 10 }, { name: "c.msg", size: 10 }]
  assert.equal(pickPrefillFile(files)?.name, "b.docx")
  assert.equal(pickPrefillFile([{ name: "c.msg", size: 10 }]), null)
})

test("emlText decodes base64 and quoted-printable text parts and skips attachments", async () => {
  const { emlText } = await import("../avaPrefill")
  const raw = [
    "Subject: Patty launch brief",
    "From: client@example.com",
    'Content-Type: multipart/mixed; boundary="b1"',
    "",
    "--b1",
    'Content-Type: multipart/alternative; boundary="b2"',
    "",
    "--b2",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "Budget is $50,000 =E2=80=93 in market 1 Feb to 31 Mar.=",
    " Thanks",
    "--b2",
    "Content-Type: text/html",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from("<p>html copy</p>").toString("base64"),
    "--b2--",
    "--b1",
    "Content-Type: text/plain",
    "Content-Disposition: attachment; filename=x.txt",
    "",
    "ATTACHED",
    "--b1--",
  ].join("\r\n")
  const t = emlText(raw)
  assert.match(t, /Subject: Patty launch brief/)
  assert.match(t, /Budget is \$50,000 – in market 1 Feb to 31 Mar\. Thanks/)
  assert.doesNotMatch(t, /html copy|ATTACHED/)
  assert.match(emlText("Subject: x\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: base64\r\n\r\n" + Buffer.from("<b>Hi</b> there").toString("base64")), /Hi there/)
})

test("images stop at 3.7 MB", async () => {
  const { prefillFileProblem } = await import("../avaPrefill")
  assert.match(prefillFileProblem("a.png", 3_900_000) ?? "", /3\.7 MB/)
  assert.equal(prefillFileProblem("a.pdf", 3_900_000), null)
})
