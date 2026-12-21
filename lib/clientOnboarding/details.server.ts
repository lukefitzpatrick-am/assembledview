import "server-only"

import { lookup as dnsLookup } from "node:dns/promises"

import { getAnthropicClient } from "@/lib/ava/anthropic"
import { completeClaudeMessage } from "@/lib/ava/modelConfig"
import { fileText, noTextNote } from "@/lib/ava/tools/searchClientFiles"
import { emlText, PREFILL_IMAGE_TYPES, PREFILL_TEXT_CAP } from "@/lib/campaignSetup/avaPrefill"
import { isHtml, makeFetchUrl } from "@/lib/siteWatch/fetchPage"

import {
  abnSuggestions,
  buildDetailsPrompt,
  EMIT_CLIENT_DETAILS_TOOL,
  isValidAbn,
  pageText,
  parseAbnRecord,
  parseDetailSuggestions,
  pickScanPages,
  type AbnRecord,
  type Suggestion,
} from "./details"
import { ABR_ABN_DETAILS_URL } from "@/lib/config/endpoints"
import { formSuggestions, readFormDocx } from "./form"
import type { FormAnswers } from "./formFields"

/** CC3 server side: reads only, saves nothing. Every outside page goes through Site Watch's checked fetch. */
export type DetailsResult =
  | { ok: true; suggestions: Suggestion[]; read: string[]; register?: AbnRecord; form?: { answers: FormAnswers; rejected: string[] } }
  | { ok: false; status: number; error: string }

type Block =
  | { type: "text"; text: string }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } }
  | { type: "image"; source: { type: "base64"; media_type: "image/png" | "image/jpeg"; data: string } }

async function askAva(clientName: string, sources: string[], blocks: Block[]): Promise<Suggestion[]> {
  const prompt = buildDetailsPrompt({ clientName, sources })
  const res = await completeClaudeMessage(getAnthropicClient(), "chat", {
    system: prompt.system,
    tools: [EMIT_CLIENT_DETAILS_TOOL],
    tool_choice: { type: "tool", name: EMIT_CLIENT_DETAILS_TOOL.name },
    messages: [{ role: "user", content: [...blocks, { type: "text", text: prompt.user }] }],
  })
  const use = res.content.find((b) => b.type === "tool_use")
  return use?.type === "tool_use" ? parseDetailSuggestions(use.input, sources) : []
}

/** Site Watch's checked fetch with a shorter budget, so a whole scan fits the route's 60 seconds. */
const fetchUrl = makeFetchUrl({
  fetch: (input, init) => fetch(input, init),
  lookup: (host) => dnsLookup(host, { all: true, verbatim: true }),
  timeoutMs: 10_000,
})

/** Q541: the home page and up to 9 about, contact, privacy and terms pages of the client's own site. */
export async function scanWebsite(clientName: string, address: string): Promise<DetailsResult> {
  const start = /^https?:\/\//i.test(address) ? address : `https://${address}`
  const home = await fetchUrl(start)
  if (!home.ok) return { ok: false, status: 422, error: `AV could not open ${address}: ${home.error}.` }
  if (home.status >= 400 || !isHtml(home)) return { ok: false, status: 422, error: `AV could not read ${address} (status ${home.status}).` }
  const pages = await Promise.all(pickScanPages(home.body, home.finalUrl).map((u) => fetchUrl(u)))
  const read = [home, ...pages].flatMap((p) => (p.ok && p.status < 400 && isHtml(p) ? [{ url: p.finalUrl, text: pageText(p.body) }] : []))
  const blocks: Block[] = read.map((p) => ({ type: "text", text: `<page source="${p.url}">\n${p.text}\n</page>` }))
  const sources = read.map((p) => p.url)
  const suggestions = await askAva(clientName, sources, blocks)
  // The site's own address is a fact of the scan, not a guess, unless it redirected to another site.
  const bare = (u: string) => new URL(u).hostname.replace(/^www\./, "")
  if (!suggestions.some((s) => s.field === "website") && bare(home.finalUrl) === bare(start)) suggestions.push({ field: "website", value: new URL(home.finalUrl).origin + "/", source: home.finalUrl })
  return { ok: true, suggestions, read: sources }
}

/** Q541 documents: one file, read in memory and dropped, as the campaign brief prefill does. */
export async function readDocument(clientName: string, fileName: string, bytes: Buffer): Promise<DetailsResult> {
  const name = fileName.replace(/["<>]/g, "").slice(0, 200)
  const ext = name.toLowerCase().split(".").pop() ?? ""
  // Our own client information form comes back as a .docx with tagged boxes: read exactly, no AVA.
  const form = ext === "docx" ? await readFormDocx(bytes) : null
  if (form) {
    const { suggestions, answers, rejected } = formSuggestions(form, name)
    return { ok: true, suggestions, read: [name], form: { answers, rejected } }
  }
  const image = PREFILL_IMAGE_TYPES[ext]
  let block: Block
  if (ext === "pdf") block = { type: "document", source: { type: "base64", media_type: "application/pdf", data: bytes.toString("base64") } }
  else if (image) block = { type: "image", source: { type: "base64", media_type: image, data: bytes.toString("base64") } }
  else {
    const text = ext === "eml" ? emlText(bytes.toString("utf8")) : await fileText(name, bytes)
    if (!text?.trim()) return { ok: false, status: 422, error: noTextNote(name) }
    block = { type: "text", text: `<document source="${name}">\n${text.slice(0, PREFILL_TEXT_CAP)}\n</document>` }
  }
  return { ok: true, suggestions: await askAva(clientName, [name], [block]), read: [name] }
}

/** Q542: the government ABN Lookup JSON service. Needs ABN_LOOKUP_GUID (free registration at abr.business.gov.au). */
export async function checkAbn(abn: string): Promise<DetailsResult> {
  const digits = abn.replace(/\s/g, "")
  if (!isValidAbn(digits)) return { ok: false, status: 400, error: "That is not a valid ABN (11 digits that pass the ABN check)." }
  const guid = process.env.ABN_LOOKUP_GUID?.trim()
  if (!guid) return { ok: false, status: 503, error: "The ABN register check is not set up yet: ABN_LOOKUP_GUID is missing." }
  const url = `${ABR_ABN_DETAILS_URL}?abn=${digits}&callback=c&guid=${encodeURIComponent(guid)}`
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return { ok: false, status: 502, error: `The ABN register answered ${res.status}. Try again later.` }
    const record = parseAbnRecord(await res.text())
    if ("error" in record) return { ok: false, status: 422, error: record.error }
    return { ok: true, suggestions: abnSuggestions(record), read: ["ABN register"], register: record }
  } catch {
    return { ok: false, status: 502, error: "The ABN register did not answer. Try again later." }
  }
}
