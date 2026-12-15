import { redirect } from "next/navigation"

/**
 * `/finance` entry. Q646: land on Month-end.
 * Middleware + next.config also redirect; this is the rewrite-bypass fallback.
 */
export default function FinancePage() {
  redirect("/finance/month-end")
}
