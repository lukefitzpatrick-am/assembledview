"use client"

/** + Create in the top bar (phase A, switch campaign_shell_create, admins only). Campaign is the first item. */
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useAuthContext } from "@/contexts/AuthContext"
import { clientFeatureOn } from "@/lib/features/client"

export function CreateMenu() {
  const { isAdmin } = useAuthContext()
  if (!isAdmin || !clientFeatureOn("campaign_shell_create")) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="sm" variant="outline">
          + Create
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href="/mediaplans/new">Campaign</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/scopes-of-work/create">Scope of work</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/mediaplans/create">Media plan only</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
