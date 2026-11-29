/**
 * Evidence block (AVA phase 1, switch `ava_helpers`). A decision helper returns
 * the figures it used, each with the app function it came from, the date it is
 * true for and the screen that shows it. AVA lists them under "Evidence" and
 * states no figure that is not in a tool result.
 */
export type AvaEvidence = {
  label: string
  value: string | number
  /** The app function (or registered measure) that produced the value. */
  source: string
  /** YYYY-MM-DD the value is true for. */
  asAt: string
  /** App path that shows the same figure. */
  href?: string
}
