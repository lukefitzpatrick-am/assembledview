/**
 * AVA's client brain writer (Q82): saves a brain AVA proposed only after the
 * person pressed Save on the card that showed the full text. Links the card
 * listed are written; a link someone filled since the card was drawn is kept
 * unless the proposal said to overwrite.
 */
import "server-only"

import { invalidateClientsCache } from "@/lib/cache/clientsCache"
import { fetchClientById } from "@/lib/clients/fetchClientById"
import { updateClientPostgresFirst } from "@/lib/data/writeClients"
import { invalidateCachedClients } from "@/lib/finance/xanoReferenceCache"
import { CLIENT_LINK_FIELDS } from "@/lib/types/clientProfile"

import type { ClientBrainProposal } from "./types"

export type ClientBrainResult = { ok: true; clientId: number } | { ok: false; error: string }

export async function saveClientBrainFromProposal(p: ClientBrainProposal): Promise<ClientBrainResult> {
  const existing = await fetchClientById(p.clientId)
  if (!existing) return { ok: false, error: "That client no longer exists." }
  const patch: Record<string, unknown> = { client_brain: p.brain, client_brain_updated_at: Date.now() }
  for (const field of CLIENT_LINK_FIELDS) {
    const next = p.links[field]?.trim()
    if (!next) continue
    const current = typeof existing[field] === "string" ? String(existing[field]).trim() : ""
    if (current && current !== next && !p.overwriteLinks) continue
    patch[field] = next
  }
  const result = await updateClientPostgresFirst(p.clientId, patch, "patch")
  if ("notFound" in result) return { ok: false, error: "That client no longer exists." }
  invalidateClientsCache()
  invalidateCachedClients()
  return { ok: true, clientId: p.clientId }
}
