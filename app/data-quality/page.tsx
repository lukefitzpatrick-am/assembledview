import { redirect } from "next/navigation"

/** Data quality opens on Sources (Luke, 15 Dec). The queue lives at /data-quality/queue. */
export default function DataQualityPage() {
  redirect("/data-quality/sources")
}
