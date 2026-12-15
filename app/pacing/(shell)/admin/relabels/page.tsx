import { redirect } from "next/navigation"

/** Relabels moved to Data quality (Q454). Old links keep their query. */
export default async function PacingAdminRelabelsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(sp)) for (const one of [v].flat()) if (one != null) q.append(k, one)
  const s = q.toString()
  redirect(s ? `/data-quality/relabel?${s}` : "/data-quality/relabel")
}
