/** A Tasks item AVA proposed (R4, roadmap 2.3); signed into the proposal token. */
export type CodexTaskProposal = {
  title: string
  clientId: number
  clientName: string
  mbaNumber: string | null
  dueOn: string | null
  assigneeEmail: string
}
