/** A Tasks item AVA proposed (R4, roadmap 2.3); signed into the proposal token. */
export type CodexTaskProposal = {
  title: string
  clientId: number
  clientName: string
  mbaNumber: string | null
  dueOn: string | null
  assigneeEmail: string
}

/** An Outlook draft AVA proposed (R8); signed into the proposal token. The person sends it from Outlook. */
export type MailDraftProposal = {
  to: string[]
  cc: string[]
  subject: string
  body: string
}
