/**
 * `ava_helpers`: starter prompts for pages the decision helpers answer.
 * null keeps the widget's mode chips.
 */
export function pageStarterChips(pathname: string | undefined): string[] | null {
  const p = pathname ?? ""
  if (p === "/pacing" || p.startsWith("/pacing/")) {
    return ["What needs attention in pacing today?", "Which lines are over-pacing?", "Which clients have the most lines behind?"]
  }
  if (p === "/data-quality" || p.startsWith("/data-quality/")) {
    return ["What are my open data quality items?", "Which data quality items are overdue?", "What is unassigned?"]
  }
  if (p === "/dashboard") {
    return ["What should I do today?", "What needs attention in pacing today?", "What are my open data quality items?"]
  }
  if (p === "/finance" || p.startsWith("/finance/")) {
    return ["Is month end ready to send?", "Which invoices are held above plan, and why?"]
  }
  return null
}
