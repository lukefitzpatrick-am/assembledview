/** Pure checks for the campaign folder template (browser safe). */

/** Folder names SharePoint accepts: trimmed, 1 to 100 characters, none of " * : < > ? / \ |, no leading or trailing dot. */
export function cleanFolderList(lines: unknown): { folders: string[] } | { error: string } {
  if (!Array.isArray(lines)) return { error: "folders must be a list." }
  const folders = lines.map((l) => (typeof l === "string" ? l.trim() : "")).filter(Boolean)
  if (folders.length === 0 || folders.length > 40) return { error: "Give between 1 and 40 folders." }
  const bad = folders.find((f) => f.length > 100 || /["*:<>?/\\|]/.test(f) || /^\.|\.$/.test(f))
  if (bad) return { error: `"${bad}" can't be a SharePoint folder name.` }
  if (new Set(folders.map((f) => f.toLowerCase())).size !== folders.length) return { error: "Two folders have the same name." }
  return { folders }
}
