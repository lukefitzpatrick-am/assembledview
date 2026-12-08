import { Suspense } from "react"
import { LineDeepDiveClient } from "./LineDeepDiveClient"

export default function PacingLineDeepDivePage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-muted-foreground">Loading…</div>
      }
    >
      <LineDeepDiveClient />
    </Suspense>
  )
}
