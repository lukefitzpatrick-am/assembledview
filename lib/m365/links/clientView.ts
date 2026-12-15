/** Shapes for Admin > Microsoft 365, one client (clientView.server.ts, components/m365/M365AdminClients.tsx). */
export type ClientCampaign = {
  mba: string
  name: string
  status: string | null
  publishedEnd: string | null
  linked: boolean
  linkStatus: string | null
  lastError: string | null
  webUrl: string | null
  channelWebUrl: string | null
  /** moves | moved | held | stays | not_linked */
  rule: "moves" | "moved" | "held" | "stays" | "not_linked"
  ruleText: string
}

export type ClientView = {
  code: string
  link: { name: string; webUrl: string; teamId: string | null } | null
  ruleOn: boolean | null
  campaigns: ClientCampaign[]
}

export type LiveState = {
  folder: { name: string; where: string; webUrl: string } | { error: string } | null
  channel: { name: string; archived: boolean; description: string } | { error: string } | null
  moves: { fy: string; movedAt: string; movedBy: string; undoneAt: string | null; undoneBy: string | null; channelArchived: boolean; lastError: string | null }[]
  log: { at: string; action: string; outcome: string; actor: string | null; error: string | null }[]
}
