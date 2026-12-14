/**
 * Teams audit (pure, browser safe): a linked campaign's channel name and
 * folders against the standard, "Campaign Name - MBA Number" and the latest
 * campaign folder template. Each template folder is OK, Rename (a near miss:
 * same leading number, or the same words give or take case, punctuation and
 * a plural) or Add. Folders outside the template are listed and left alone.
 * Nothing is changed here: the person sees this list and presses Fix.
 */

export type AuditFolder =
  | { kind: "ok"; name: string }
  | { kind: "rename"; name: string; fromId: string; from: string }
  | { kind: "add"; name: string }

export type CampaignAudit = {
  /** rename: the name differs and there is a channel to rename (a folder-only link is shown, not renamed). */
  channel: { current: string; expected: string; rename: boolean; differs: boolean; hasChannel: boolean }
  folders: AuditFolder[]
  /** Folders inside the campaign folder that are not in the template (left as they are). */
  extras: string[]
}

/** "04. Media Responses" gives "04"; no leading number gives null. */
export function folderNumber(name: string): string | null {
  const m = /^\s*(\d{1,3})\s*[.)\-_ ]/.exec(name)
  return m ? m[1].padStart(2, "0") : null
}

/** Words only, lower case, a trailing plural "s" dropped from each word. */
export function folderWords(name: string): string {
  return name
    .toLowerCase()
    .replace(/^\s*\d{1,3}\s*[.)\-_ ]/, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w))
    .join(" ")
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function auditCampaign(input: {
  expectedChannelName: string
  /** The channel's name, or the folder's name when only a folder is linked. */
  currentName: string
  hasChannel: boolean
  template: readonly string[]
  children: readonly { id: string; name: string }[]
}): CampaignAudit {
  const used = new Set<string>()
  const exact = new Map<string, { id: string; name: string }>()
  for (const t of input.template) {
    const hit = input.children.find((c) => !used.has(c.id) && same(c.name, t))
    if (hit) {
      used.add(hit.id)
      exact.set(t, hit)
    }
  }
  // Near misses, words first across the whole template, then numbers from what is left. A near miss
  // must be the only candidate (AV never guesses between two), and a folder whose words belong to
  // another template folder is never taken by number ("03. Creative" is not renamed "03. Reports").
  const near = new Map<string, { id: string; name: string }>()
  const isTemplate = (name: string) => input.template.some((t) => same(t, name))
  const wordsOfOther = (name: string, t: string) => input.template.some((o) => o !== t && folderWords(o) === folderWords(name))
  for (const pass of ["words", "number"] as const) {
    for (const t of input.template) {
      if (exact.has(t) || near.has(t)) continue
      const left = input.children.filter((c) => !used.has(c.id) && !isTemplate(c.name))
      const hits =
        pass === "words"
          ? left.filter((c) => folderWords(c.name) === folderWords(t))
          : folderNumber(t)
            ? left.filter((c) => folderNumber(c.name) === folderNumber(t) && !wordsOfOther(c.name, t))
            : []
      if (hits.length === 1) {
        used.add(hits[0].id)
        near.set(t, hits[0])
      }
    }
  }
  const folders: AuditFolder[] = input.template.map((t) => {
    if (exact.has(t)) return { kind: "ok", name: t }
    const pick = near.get(t)
    return pick ? { kind: "rename", name: t, fromId: pick.id, from: pick.name } : { kind: "add", name: t }
  })
  return {
    channel: {
      current: input.currentName,
      expected: input.expectedChannelName,
      rename: input.hasChannel && !same(input.currentName, input.expectedChannelName),
      differs: !same(input.currentName, input.expectedChannelName),
      hasChannel: input.hasChannel,
    },
    folders,
    extras: input.children.filter((c) => !used.has(c.id)).map((c) => c.name),
  }
}

/**
 * What the person ticked, exactly as shown: the channel name they saw, and
 * each rename's folder id and new name. Checked against a fresh audit: only
 * changes it still lists the same way are kept.
 */
export type AuditFix = { channelTo: string | null; renames: { fromId: string; name: string }[]; adds: string[] }

export function fixesStillValid(audit: CampaignAudit, picked: AuditFix) {
  const renames = new Set(picked.renames.map((r) => `${r.fromId}\n${r.name.toLowerCase()}`))
  const adds = new Set(picked.adds.map((n) => n.toLowerCase()))
  return {
    renameChannel: audit.channel.rename && picked.channelTo !== null && picked.channelTo === audit.channel.expected,
    renames: audit.folders.filter(
      (f): f is Extract<AuditFolder, { kind: "rename" }> => f.kind === "rename" && renames.has(`${f.fromId}\n${f.name.toLowerCase()}`),
    ),
    adds: audit.folders.filter((f) => f.kind === "add" && adds.has(f.name.toLowerCase())).map((f) => f.name),
  }
}
