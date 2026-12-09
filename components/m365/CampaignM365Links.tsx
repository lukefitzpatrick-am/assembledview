"use client"

/** Campaign edit page: links to the campaign's folder and channel, when linked. Renders nothing otherwise. */
import { useEffect, useState } from "react"
import { M365OpenLinks, type M365OpenLink } from "@/components/m365/M365OpenLinks"

export function CampaignM365Links({ mbaNumber }: { mbaNumber: string }) {
  const [link, setLink] = useState<M365OpenLink | null>(null)
  useEffect(() => {
    let live = true
    fetch(`/api/admin/m365-links?mba=${encodeURIComponent(mbaNumber)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { link?: M365OpenLink | null } | null) => {
        if (live) setLink(body?.link ?? null)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [mbaNumber])
  return <M365OpenLinks link={link} folderLabel="Open folder" />
}
