/**
 * Validates a link an admin picked on the reconciliation page (pure).
 * Addresses must be on the tenant's SharePoint host (folders, sites) or
 * Teams (channels); anything else is refused.
 */
import type { LinkRecordType, NewLink } from "@/lib/m365/links/scan"

const TYPES: LinkRecordType[] = ["client", "campaign", "not_a_campaign"]
const TEAMS_HOSTS = ["teams.microsoft.com", "teams.cloud.microsoft"]

function str(v: unknown, max = 2000): string | null {
  if (typeof v !== "string") return null
  const s = v.trim()
  return s && s.length <= max ? s : null
}

function httpsHost(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === "https:" ? u.hostname.toLowerCase() : null
  } catch {
    return null
  }
}

export function parsePersonLink(body: Record<string, unknown>, sharepointHost: string): { link: NewLink } | { error: string } {
  const recordType = body.recordType as LinkRecordType
  if (!TYPES.includes(recordType)) return { error: "recordType must be client, campaign or not_a_campaign." }
  const clientCode = str(body.clientCode, 40)?.toLowerCase()
  const name = str(body.name, 400)
  const webUrl = str(body.webUrl)
  if (!clientCode || !name || !webUrl) return { error: "clientCode, name and webUrl are required." }
  if (httpsHost(webUrl) !== sharepointHost.toLowerCase()) return { error: `webUrl must be on https://${sharepointHost}.` }
  const channelWebUrl = str(body.channelWebUrl)
  if (channelWebUrl && !TEAMS_HOSTS.includes(httpsHost(channelWebUrl) ?? "")) return { error: "channelWebUrl must be a Teams address." }
  const itemId = str(body.itemId, 200)
  const recordKey = recordType === "not_a_campaign" ? itemId : str(body.recordKey, 100)
  if (!recordKey) return { error: recordType === "not_a_campaign" ? "itemId is required." : "recordKey is required." }
  return {
    link: {
      recordType,
      recordKey: recordType === "client" ? recordKey.toLowerCase() : recordKey,
      clientCode,
      teamId: str(body.teamId, 200),
      channelId: str(body.channelId, 200),
      driveId: str(body.driveId, 200),
      itemId,
      name,
      webUrl,
      channelWebUrl,
    },
  }
}
