/**
 * Start the plan (campaign path phase A, switch campaign_shell_create): the
 * create page opened as /mediaplans/create?mba=<mba> for a campaign made by
 * Create campaign. The campaign's master already exists with no version, so
 * the page treats it as a held master (createHeldMaster.ts): client and MBA
 * locked, no new MBA number fetched, and the first save writes only the
 * version against it (handleSaveMediaPlan returns the held id; POST
 * /api/mediaplans is never called). Create page only; the edit page is not
 * involved.
 */
import { parsePrefillYmd } from "@/lib/mediaplan/createPrefill"

export type ShellForCreate = {
  masterId: number
  mba: string
  clientId: number | null
  clientName: string
  clientCode: string
  campaignName: string
  status: string
  start: string | null
  end: string | null
  budgetCents: number | null
  hasVersion: boolean
}

export type ShellLoad =
  | { kind: "fill"; shell: ShellForCreate; values: { name: string; start: Date | null; end: Date | null; budgetDollars: number | null } }
  | { kind: "redirect"; to: string; message?: string }
  | { kind: "error"; message: string }

/** Pure: what the create page does with a loaded shell. */
export function decideShellLoad(shell: ShellForCreate | null): ShellLoad {
  if (!shell) return { kind: "error", message: "That campaign wasn't made by Create campaign, so the plan can't start from it here." }
  const page = `/mediaplans/mba/${encodeURIComponent(shell.mba)}`
  if (shell.hasVersion) return { kind: "redirect", to: `${page}/edit` }
  if (shell.status.toLowerCase() === "cancelled") return { kind: "redirect", to: page, message: "This campaign is cancelled, so a plan can't start on it." }
  if (shell.clientId == null || !shell.clientCode) return { kind: "error", message: "This campaign's client has no client code, so the plan can't start on it." }
  return {
    kind: "fill",
    shell,
    values: {
      name: shell.campaignName,
      start: parsePrefillYmd(shell.start),
      end: parsePrefillYmd(shell.end),
      budgetDollars: shell.budgetCents == null ? null : shell.budgetCents / 100,
    },
  }
}

export async function loadShellForCreate(mba: string): Promise<ShellLoad> {
  const res = await fetch(`/api/campaigns/setup?mba=${encodeURIComponent(mba)}`).catch(() => null)
  if (!res) return { kind: "error", message: "The campaign could not be loaded. Check your connection and reload." }
  if (res.status === 404) return decideShellLoad(null)
  if (!res.ok) return { kind: "error", message: "The campaign could not be loaded. Reload the page." }
  const body = (await res.json().catch(() => null)) as { shell?: ShellForCreate } | null
  return decideShellLoad(body?.shell ?? null)
}
