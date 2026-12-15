import { codeFromTeamName } from "@/lib/m365/links/match"

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

/** True when the Team looks like this client's: its name ends in the code, or starts with the client's name (pure). */
export function teamMatchesClient(teamName: string, code: string, clientName: string): boolean {
  if (codeFromTeamName(teamName) === code) return true
  const t = words(teamName)
  const n = words(clientName)
  return n.length > 2 && (t === n || t.startsWith(`${n} `))
}
