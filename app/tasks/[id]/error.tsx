"use client"

import { CodexRouteError } from "@/components/tasks/CodexRouteStates"

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CodexRouteError error={error} reset={reset} title="This task couldn't load" />
}
