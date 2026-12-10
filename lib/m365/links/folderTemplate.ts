/** Pure checks for the campaign folder template (browser safe). */

/** Why a name can't be a SharePoint folder (or Teams channel) name, or null when it can. */
export function folderNameProblem(name: string): string | null {
  if (name.length > 100) return "is longer than 100 characters"
  if (/["*:<>?/\\|]/.test(name)) return 'has one of " * : < > ? / \\ |'
  if (/^\.|\.$/.test(name)) return "starts or ends with a dot"
  return null
}

/** Folder names SharePoint accepts: trimmed, 1 to 100 characters, none of " * : < > ? / \ |, no leading or trailing dot. */
export function cleanFolderList(lines: unknown): { folders: string[] } | { error: string } {
  if (!Array.isArray(lines)) return { error: "folders must be a list." }
  const folders = lines.map((l) => (typeof l === "string" ? l.trim() : "")).filter(Boolean)
  if (folders.length === 0 || folders.length > 40) return { error: "Give between 1 and 40 folders." }
  const bad = folders.find((f) => folderNameProblem(f) !== null)
  if (bad) return { error: `"${bad}" can't be a SharePoint folder name.` }
  if (new Set(folders.map((f) => f.toLowerCase())).size !== folders.length) return { error: "Two folders have the same name." }
  return { folders }
}

/**
 * Template folders not among `have` (a campaign folder's direct children).
 * Exact names, any case: a near miss such as "04. Media Response" counts as
 * missing, so the person sees it before AV makes anything (AV never renames).
 */
export function missingTemplateFolders(template: readonly string[], have: readonly string[]): string[] {
  const there = new Set(have.map((h) => h.trim().toLowerCase()))
  return template.filter((t) => !there.has(t.trim().toLowerCase()))
}
