"use client"

import { CodexRouteError } from "@/components/tasks/CodexRouteStates"

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CodexRouteError error={error} reset={reset} title="This project couldn't load" backHref="/tasks?tab=projects" backLabel="Back to projects" />
}
