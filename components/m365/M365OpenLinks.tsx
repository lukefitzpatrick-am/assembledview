/**
 * "Open in SharePoint" and "Open in Teams" for a linked client or campaign
 * (phase 0, admins). Renders nothing when there is no link. Plain anchors:
 * Microsoft 365 checks the person's own access when they open it.
 */
import { Button } from "@/components/ui/button"

export type M365OpenLink = { webUrl: string; channelWebUrl: string | null }

export function M365OpenLinks({ link, folderLabel = "Open in SharePoint" }: { link: M365OpenLink | null | undefined; folderLabel?: string }) {
  if (!link) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild size="sm" variant="outline">
        <a href={link.webUrl} target="_blank" rel="noreferrer">
          {folderLabel}
        </a>
      </Button>
      {link.channelWebUrl ? (
        <Button asChild size="sm" variant="outline">
          <a href={link.channelWebUrl} target="_blank" rel="noreferrer">
            Open in Teams
          </a>
        </Button>
      ) : null}
    </div>
  )
}
