import "server-only"

import { readFile } from "node:fs/promises"
import path from "node:path"

import { put } from "@vercel/blob"
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm"

import { getDb } from "@/db"
import { clientContractFiles, clients } from "@/db/schema"
import { getPrivateBlob } from "@/lib/creative/getPrivateBlob"
import { isMarkerApplied } from "@/lib/db/markers"
import { getMelbourneTodayISO } from "@/lib/dates/melbourne"
import { CLIENT_FEE_FIELD_BY_MEDIA } from "@/lib/finance/clientFeeChannels"
import { retainerMonthlyDollars } from "@/lib/finance/retainers/schedule"
import { loadRetainersByClient } from "@/lib/finance/retainers/store.server"

import { readFormAnswers } from "./forms.server"
import { contractTerm, endingDue, type ContractTerm } from "./contracts/ending"
import { CHANNEL_MIX } from "./contracts/options"
import {
  commercialTermsOf,
  CONTRACT_OPTION_DEFAULTS,
  contractFileName,
  fillContract,
  signedFileName,
  type ContractDocument,
  type CommercialTerms,
  type ContractInput,
  type FeeRow,
} from "./contracts/fill"

/**
 * CC4 contract step (Q533 to Q537, Q576): the only reader and writer of
 * client_contract_files. AV never sends a contract (Q537): it makes drafts a
 * person downloads, keeps the signed copy a person uploads, and records an
 * admin's Start without signed contract. Files are private Blob objects.
 * Before 0169 reads are empty and writes are 503.
 */
const CONTRACTS_MARKER = "0169_client_contracts"
const NOT_READY = "Contracts need the 0169 database update first."
const TEMPLATE_FILE: Record<ContractDocument, string> = {
  agreement: "Assembled-Media-Services-Agreement.dotx",
  terms: "Assembled-Media-Terms-and-Conditions.dotx",
  appointment: "Assembled-Media-Letter-of-Appointment.dotx",
}
/** Vercel takes at most 4.5 MB in a request body. */
const SIGNED_MAX_BYTES = 4 * 1024 * 1024
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

type Fail = { ok: false; status: number; error: string }
const fail = (status: number, error: string): Fail => ({ ok: false, status, error })

export type ContractFile = {
  id: number
  kind: "draft" | "signed" | "override"
  document: ContractDocument
  fileName: string | null
  sizeBytes: number | null
  leftUnfilled: string[]
  reason: string | null
  signedOn: string | null
  signedBy: string | null
  createdBy: string
  createdAt: string
}

/** What the Contract card starts from: the client's own details and fee columns, and the template defaults (Q536). */
export type ContractDefaults = Omit<ContractInput, "today"> & { clientName: string; clientFees: Record<string, number> }

/** The current term's dates (Q746 to Q749), and whether its 90-day alert is on. */
type ContractTermRead = ContractTerm & { due: boolean }

export type ContractRead = { ready: boolean; files: ContractFile[]; defaults: ContractDefaults | null; term: ContractTermRead | null }

/** The newest live agreement row (draft, or a signed copy with typed dates) that gives a term. */
function termOf(rows: { document: string; kind: string; filled: unknown }[], today: string): ContractTermRead | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]
    if (r.document !== "agreement" || r.kind === "override") continue
    const term = contractTerm(r.filled, today)
    if (term) return { ...term, due: endingDue(term, today) }
  }
  return null
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v))

async function defaultsFor(clientId: number): Promise<ContractDefaults | null> {
  const [c] = await getDb().select().from(clients).where(eq(clients.id, clientId)).limit(1)
  if (!c) return null
  const row = c as unknown as Record<string, unknown>
  const clientFees: Record<string, number> = {}
  // In scope to start: every channel with a fee on the client record, else the template's Paid Search and Paid Social.
  const withFee: FeeRow[] = CHANNEL_MIX.flatMap((ch) => {
    const field = CLIENT_FEE_FIELD_BY_MEDIA[ch.key as keyof typeof CLIENT_FEE_FIELD_BY_MEDIA]
    const fee = field ? num(row[field.replace(/_([a-z])/g, (_, x: string) => x.toUpperCase())]) : null
    if (fee === null || fee <= 0) return []
    clientFees[ch.label] = fee
    return [{ channel: ch.label, key: ch.key, feePct: fee, commission: false }]
  })
  const feeRows: FeeRow[] = withFee.length
    ? withFee
    : CHANNEL_MIX.filter((ch) => ch.key === "search" || ch.key === "socialMedia").map((ch) => ({ channel: ch.label, key: ch.key, feePct: null, commission: false }))
  // Q739: the retainer record holds the amount once 0178 is applied (its first live retainer this month); before that the client record.
  const today = getMelbourneTodayISO()
  const retainers = (await loadRetainersByClient())?.get(clientId)
  const live = retainers?.find((r) => !r.archived && today.slice(0, 7) >= r.startMonth && (!r.endMonth || today.slice(0, 7) <= r.endMonth))
  const monthly = retainers ? (live ? retainerMonthlyDollars(live, today) : null) : num(c.monthlyretainer)
  // The client information form's trading name, when the client gave one (Q894).
  const form = await readFormAnswers(clientId)
  const address = [c.streetaddress, c.suburb, [c.stateDropdown, c.postcode].filter(Boolean).join(" ")].filter((s) => s && String(s).trim()).join(", ")
  return {
    clientName: c.mpClientName ?? "",
    legalName: c.legalbusinessname ?? "",
    tradingName: form.trading_name ?? "",
    abn: (c.abn ?? "").replace(/\s/g, ""),
    address,
    startDate: today,
    termYears: 3,
    noticeDays: 90,
    paymentDays: num(c.paymentDays),
    ...CONTRACT_OPTION_DEFAULTS,
    feeRows,
    retainer: monthly !== null && monthly > 0 ? { monthlyFee: monthly, atRiskPct: null, npsSharePct: 50, npsMin: 7, kpis: [] } : null,
    clientFees,
  }
}

function toFile(r: typeof clientContractFiles.$inferSelect): ContractFile {
  return {
    id: r.id,
    kind: r.kind as ContractFile["kind"],
    document: r.document as ContractDocument,
    fileName: r.fileName,
    sizeBytes: r.sizeBytes,
    leftUnfilled: r.leftUnfilled,
    reason: r.reason,
    signedOn: r.signedOn,
    signedBy: r.signedBy,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  }
}

async function liveFiles(clientId: number) {
  return getDb()
    .select()
    .from(clientContractFiles)
    .where(and(eq(clientContractFiles.clientId, clientId), isNull(clientContractFiles.archivedAt)))
    .orderBy(asc(clientContractFiles.createdAt), asc(clientContractFiles.id))
}

export async function readContract(clientId: number): Promise<ContractRead> {
  const defaults = await defaultsFor(clientId)
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return { ready: false, files: [], defaults, term: null }
  const rows = await liveFiles(clientId)
  return { ready: true, files: rows.map(toFile), defaults, term: termOf(rows, getMelbourneTodayISO()) }
}

/** One client's term that is in its alert window, for the daily bell notice. */
export type EndingItem = { clientId: number; what: "contract" | "retainer"; endDate: string; decideBy: string | null }

/**
 * Every active client whose contract term is in its 90-day alert window today. Empty before 0169.
 * Archived clients are left out once 0175 is live.
 */
export async function contractEndings(today: string): Promise<EndingItem[]> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return []
  const archive = await isMarkerApplied("0175_client_archive")
  const rows = await getDb()
    .select({ clientId: clientContractFiles.clientId, document: clientContractFiles.document, kind: clientContractFiles.kind, filled: clientContractFiles.filled })
    .from(clientContractFiles)
    .innerJoin(clients, eq(clients.id, clientContractFiles.clientId))
    .where(and(eq(clientContractFiles.document, "agreement"), isNull(clientContractFiles.archivedAt), archive ? isNull(clients.archivedAt) : undefined))
    .orderBy(asc(clientContractFiles.createdAt), asc(clientContractFiles.id))
  const byClient = new Map<number, typeof rows>()
  for (const r of rows) byClient.set(r.clientId, [...(byClient.get(r.clientId) ?? []), r])
  return [...byClient].flatMap(([clientId, list]) => {
    const term = termOf(list, today)
    return term?.due ? [{ clientId, what: "contract" as const, endDate: term.endDate, decideBy: term.decideBy }] : []
  })
}

/** Q688 Copy from a client: other clients with a live agreement draft, by name. */
export async function copyableClients(clientId: number): Promise<{ clientId: number; name: string }[]> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return []
  const rows = await getDb()
    .selectDistinct({ clientId: clientContractFiles.clientId, name: clients.mpClientName })
    .from(clientContractFiles)
    .innerJoin(clients, eq(clients.id, clientContractFiles.clientId))
    .where(and(eq(clientContractFiles.kind, "draft"), eq(clientContractFiles.document, "agreement"), isNull(clientContractFiles.archivedAt), ne(clientContractFiles.clientId, clientId)))
  return rows.map((r) => ({ clientId: r.clientId, name: r.name ?? `Client ${r.clientId}` })).sort((a, b) => a.name.localeCompare(b.name))
}

/** The deal parts of another client's newest live agreement draft. Null when it has none. */
export async function copyTermsFrom(fromClientId: number): Promise<CommercialTerms | null> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return null
  const [row] = await getDb()
    .select({ filled: clientContractFiles.filled })
    .from(clientContractFiles)
    .where(and(eq(clientContractFiles.clientId, fromClientId), eq(clientContractFiles.kind, "draft"), eq(clientContractFiles.document, "agreement"), isNull(clientContractFiles.archivedAt)))
    .orderBy(desc(clientContractFiles.createdAt), desc(clientContractFiles.id))
    .limit(1)
  return row ? commercialTermsOf(row.filled) : null
}

/** Evidence for checklist items 1.10 (an agreement draft) and 1.11 (a signed agreement, or the admin's override). Empty before 0169. */
export async function contractEvidence(clientId: number): Promise<{ made: boolean; signed: boolean }> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return { made: false, signed: false }
  const files = await liveFiles(clientId)
  const agreement = files.filter((f) => f.document === "agreement")
  return { made: agreement.some((f) => f.kind === "draft"), signed: agreement.some((f) => f.kind === "signed" || f.kind === "override") }
}

async function store(clientId: number, name: string, bytes: Uint8Array, contentType: string): Promise<string> {
  const blob = await put(`client-contracts/${clientId}/${name}`, Buffer.from(bytes), { access: "private", contentType, addRandomSuffix: true })
  return blob.pathname
}

/** Q534, Q536: the agreement and the terms, plus the letter if ticked, filled and kept as drafts. Nothing is sent. */
export async function makeDrafts(
  clientId: number,
  input: Omit<ContractInput, "today">,
  withAppointment: boolean,
  actor: string,
): Promise<{ ok: true; files: ContractFile[] } | Fail> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return fail(503, NOT_READY)
  const defaults = await defaultsFor(clientId)
  if (!defaults) return fail(404, "Client not found.")
  const today = getMelbourneTodayISO()
  const docs: ContractDocument[] = withAppointment ? ["agreement", "terms", "appointment"] : ["agreement", "terms"]
  // Archived drafts count too, so a version number is never reused.
  const existing = await getDb().select({ kind: clientContractFiles.kind, document: clientContractFiles.document }).from(clientContractFiles).where(eq(clientContractFiles.clientId, clientId))
  const made: ContractFile[] = []
  for (const doc of docs) {
    const template = await readFile(path.join(process.cwd(), "lib/clientOnboarding/contracts/assets", TEMPLATE_FILE[doc]))
    const { bytes, leftUnfilled } = await fillContract(template, doc, { ...input, today })
    const version = existing.filter((f) => f.kind === "draft" && f.document === doc).length + made.filter((f) => f.document === doc).length + 1
    const fileName = contractFileName(doc, input.tradingName || defaults.clientName || input.legalName, version, today)
    const blobPathname = await store(clientId, fileName, bytes, DOCX)
    const [row] = await getDb()
      .insert(clientContractFiles)
      .values({ clientId, kind: "draft", document: doc, fileName, blobPathname, sizeBytes: bytes.byteLength, filled: input, leftUnfilled, createdBy: actor })
      .returning()
    made.push(toFile(row))
  }
  return { ok: true, files: made }
}

/** Q537: the signed copy a person uploads, with the date and who signed for the client. */
export async function uploadSigned(input: {
  clientId: number
  document: ContractDocument
  name: string
  bytes: Uint8Array
  signedOn: string
  signedBy: string
  /** Q747: an older contract's last day, and its notice days, typed in so the end alert can run. */
  endDate?: string | null
  noticeDays?: number | null
  actor: string
}): Promise<{ ok: true; file: ContractFile } | Fail> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return fail(503, NOT_READY)
  const defaults = await defaultsFor(input.clientId)
  if (!defaults) return fail(404, "Client not found.")
  if (!/\.pdf$/i.test(input.name) || Buffer.from(input.bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") return fail(400, "Upload the signed copy as a PDF.")
  if (input.bytes.byteLength > SIGNED_MAX_BYTES) return fail(400, "The signed copy is over 4 MB. Make a smaller PDF and try again.")
  const fileName = signedFileName(input.document, defaults.clientName || defaults.legalName, input.signedOn, input.name)
  const blobPathname = await store(input.clientId, fileName, input.bytes, "application/pdf")
  const [row] = await getDb()
    .insert(clientContractFiles)
    .values({
      clientId: input.clientId,
      kind: "signed",
      document: input.document,
      fileName,
      blobPathname,
      sizeBytes: input.bytes.byteLength,
      signedOn: input.signedOn,
      signedBy: input.signedBy,
      filled: input.endDate ? { endDate: input.endDate, ...(input.noticeDays ? { noticeDays: input.noticeDays } : {}) } : null,
      createdBy: input.actor,
    })
    .returning()
  return { ok: true, file: toFile(row) }
}

/** An admin's Start without signed contract, with a reason. It stays until archived or the signed copy lands. */
export async function startWithoutSigned(clientId: number, reason: string, actor: string): Promise<{ ok: true } | Fail> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return fail(503, NOT_READY)
  if (!(await defaultsFor(clientId))) return fail(404, "Client not found.")
  const files = await liveFiles(clientId)
  if (files.some((f) => f.kind === "override")) return fail(409, "Already started without a signed contract.")
  await getDb().insert(clientContractFiles).values({ clientId, kind: "override", document: "agreement", reason, createdBy: actor })
  return { ok: true }
}

/** Remove a file or the override from the card. The Blob file is kept (archive, never delete). */
export async function archiveContractFile(clientId: number, id: number, actor: string): Promise<{ ok: true } | Fail> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return fail(503, NOT_READY)
  const rows = await getDb()
    .update(clientContractFiles)
    .set({ archivedAt: new Date().toISOString(), archivedBy: actor })
    .where(and(eq(clientContractFiles.id, id), eq(clientContractFiles.clientId, clientId), isNull(clientContractFiles.archivedAt)))
    .returning({ id: clientContractFiles.id })
  return rows.length ? { ok: true } : fail(404, "That file isn't on this client.")
}

/** The file to download, read from private Blob. Null when it is not this client's. */
export async function contractDownload(clientId: number, id: number): Promise<{ name: string; type: string; body: ReadableStream } | null> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return null
  const [row] = await getDb()
    .select()
    .from(clientContractFiles)
    .where(and(eq(clientContractFiles.id, id), eq(clientContractFiles.clientId, clientId)))
    .limit(1)
  if (!row?.blobPathname || !row.fileName) return null
  const blob = await getPrivateBlob(row.blobPathname)
  if (!blob || blob.statusCode !== 200 || !blob.stream) return null
  return { name: row.fileName, type: row.kind === "signed" ? "application/pdf" : DOCX, body: blob.stream }
}

/** CC5: every live draft and signed file with its bytes, for filing in the client's 03. Contracts. Empty before 0169. */
export async function contractFilesForFiling(clientId: number): Promise<{ name: string; bytes: Uint8Array }[]> {
  if (!(await isMarkerApplied(CONTRACTS_MARKER))) return []
  const out: { name: string; bytes: Uint8Array }[] = []
  for (const row of await liveFiles(clientId)) {
    if (!row.blobPathname || !row.fileName) continue
    const blob = await getPrivateBlob(row.blobPathname)
    if (!blob || blob.statusCode !== 200 || !blob.stream) throw new Error(`Could not read ${row.fileName} from storage.`)
    out.push({ name: row.fileName, bytes: new Uint8Array(await new Response(blob.stream).arrayBuffer()) })
  }
  return out
}
