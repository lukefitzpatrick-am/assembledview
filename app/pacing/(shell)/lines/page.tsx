import { Suspense } from "react"
import { LinesClient } from "./LinesClient"

export default function PacingLinesPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <LinesClient />
    </Suspense>
  )
}
