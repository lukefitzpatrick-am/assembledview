import { Suspense } from "react"

import { PageShell } from "@/components/layout/PageShell"
import { ProjectBoardClient } from "@/components/tasks/ProjectBoardClient"
import { EmptyState, LoadingState } from "@/components/ui/states"
import { parseId } from "@/lib/codex/projects"
import { pageMetadata } from "@/lib/nav/routeManifest"

export const metadata = pageMetadata("/tasks/projects/[id]")

type PageProps = { params: Promise<{ id: string }> }

/**
 * A Codex project board (B39). The API routes do their own
 * staff and project visibility checks.
 */
export default async function ProjectBoardPage({ params }: PageProps) {
  const id = parseId((await params).id)
  return (
    <PageShell width="full">
      {id == null ? (
        <EmptyState title="Project not found" message="Check the link and try again." />
      ) : (
        <Suspense fallback={<LoadingState rows={6} />}>
          <ProjectBoardClient projectId={id} />
        </Suspense>
      )}
    </PageShell>
  )
}
