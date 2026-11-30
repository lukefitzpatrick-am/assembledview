"use client"

/**
 * Loading and error screens for the Codex routes (phase 5): /tasks,
 * /tasks/[id] and /tasks/projects/[id] use these through their own
 * loading.tsx and error.tsx files.
 */
import Link from "next/link"
import { useEffect } from "react"

import { PageShell } from "@/components/layout/PageShell"
import { Button } from "@/components/ui/button"
import { ErrorState, LoadingState } from "@/components/ui/states"

export function CodexLoading({ label, rows = 6 }: { label: string; rows?: number }) {
  return (
    <PageShell width="standard">
      <p className="sr-only" role="status">
        {label}
      </p>
      <LoadingState rows={rows} />
    </PageShell>
  )
}

export function CodexRouteError({
  error,
  reset,
  title,
  backHref = "/tasks",
  backLabel = "Back to Tasks",
}: {
  error: Error & { digest?: string }
  reset: () => void
  title: string
  backHref?: string
  backLabel?: string
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <PageShell width="standard">
      <ErrorState
        title={title}
        message={
          error.digest
            ? `Try again. If it keeps happening, send this reference to an admin: ${error.digest}`
            : "Try again. If it keeps happening, refresh the page."
        }
        action={
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" size="sm" onClick={() => reset()}>
              Try again
            </Button>
            <Button type="button" size="sm" variant="outline" asChild>
              <Link href={backHref}>{backLabel}</Link>
            </Button>
          </div>
        }
      />
    </PageShell>
  )
}
