"use client"

import Link from "next/link"

import { FinanceSectionsShell } from "@/components/finance/sections/FinanceSectionsShell"
import { FINANCE_CHECK_ITEMS } from "@/lib/finance/sections/nav"
import { financeHref } from "@/lib/finance/sections/financeHref"
import { useFinanceScopeApplied } from "@/lib/finance/sections/useFinanceScope"

/** Report > Checks (Q649): one place for the three reconciliation checks. */
export function ChecksPageClient() {
  const applied = useFinanceScopeApplied()
  return (
    <FinanceSectionsShell title="Checks" headerNote="Do the numbers agree? Pick a check.">
      <ul className="grid gap-3 md:grid-cols-3">
        {FINANCE_CHECK_ITEMS.map((item) => (
          <li key={item.path}>
            <Link
              href={financeHref(item.path, applied)}
              className="block h-full rounded-card border border-border bg-surface-panel p-4 hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="block font-medium text-foreground">{item.label}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{item.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </FinanceSectionsShell>
  )
}
