"use client"

/**
 * Campaign path phase D: "Responses in 04" on the campaign page and the plan
 * edit page. Lists the files in the campaign's 04. Media Responses (one level
 * of partner subfolders). Read into plan sends one schedule through the
 * existing publisher ingest and opens its review page, which loads the lines
 * into the plan form for a person to check and save (switch
 * campaign_load_responses). Draft response skeleton (switch
 * campaign_response_skeleton) asks AVA for the skeleton deck in 05.
 */
import { useRouter } from "next/navigation"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { ResponseFile } from "@/lib/campaignPath/responses"
import { clientFeatureOn } from "@/lib/features/client"

type List = { folderUrl: string | null; files: ResponseFile[]; notRead: string[] }

export function CampaignResponsesButton({ mbaNumber }: { mbaNumber: string }) {
  const router = useRouter()
  const loadOn = clientFeatureOn("campaign_load_responses")
  const skeletonOn = clientFeatureOn("campaign_response_skeleton")
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<List | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [made, setMade] = useState<{ name: string; webUrl: string } | null>(null)
  const base = `/api/mediaplans/mba/${encodeURIComponent(mbaNumber)}`

  if (!loadOn && !skeletonOn) return null

  const load = async () => {
    setMessage(null)
    setList(null)
    const res = await fetch(`${base}/responses`).catch(() => null)
    const body = res ? ((await res.json().catch(() => ({}))) as Partial<List> & { error?: string }) : {}
    if (!res?.ok) return setMessage(body.error || "Could not read 04. Media Responses. Try again.")
    setList({ folderUrl: body.folderUrl ?? null, files: body.files ?? [], notRead: body.notRead ?? [] })
  }

  const readIntoPlan = async (f: ResponseFile) => {
    setBusy(f.id)
    setMessage(`Reading ${f.name}. A big schedule takes up to a minute.`)
    const res = await fetch(`${base}/responses`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemId: f.id }) }).catch(() => null)
    const body = res ? ((await res.json().catch(() => ({}))) as { reviewPath?: string; error?: string }) : {}
    setBusy(null)
    if (res?.ok && body.reviewPath) return router.push(body.reviewPath)
    setMessage(body.error || `Could not read ${f.name}. Try again.`)
  }

  const draftSkeleton = async () => {
    setBusy("skeleton")
    setMade(null)
    setMessage("AVA is reading the responses, the brief and the plan, then writing the skeleton into 05. This takes a few minutes.")
    const res = await fetch(`${base}/response-skeleton`, { method: "POST" }).catch(() => null)
    const body = res ? ((await res.json().catch(() => ({}))) as { name?: string; webUrl?: string; notes?: string[]; error?: string }) : {}
    setBusy(null)
    if (res?.ok && body.name) {
      setMade({ name: body.name, webUrl: body.webUrl ?? "" })
      setMessage(body.notes?.length ? body.notes.join(" ") : null)
      return
    }
    setMessage(body.error || "AVA could not write the skeleton. Try again.")
  }

  const readable = list?.files.filter((f) => !f.problem) ?? []
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true)
          if (loadOn) void load()
        }}
      >
        Responses in 04
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Media responses</DialogTitle>
            <DialogDescription>
              {loadOn ? "Files in this campaign's 04. Media Responses. Read into plan opens the schedule's review page; nothing is saved until you save the plan." : "AVA writes a response skeleton into 05. Campaign Presentations."}
            </DialogDescription>
          </DialogHeader>
          {loadOn ? (
            list === null && !message ? (
              <p className="text-sm text-muted-foreground" role="status">Reading the folder…</p>
            ) : list ? (
              list.files.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {list.folderUrl ? "No files in 04 yet." : "This campaign's folder has no 04 folder."}
                  {list.folderUrl ? (
                    <>
                      {" "}
                      <a className="underline underline-offset-4" href={list.folderUrl} target="_blank" rel="noreferrer">Open 04 in SharePoint</a>
                    </>
                  ) : null}
                </p>
              ) : (
                <ul className="max-h-80 space-y-1 overflow-y-auto text-sm">
                  {list.files.map((f) => (
                    <li key={f.id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <a className="underline underline-offset-4" href={f.webUrl} target="_blank" rel="noreferrer">{f.name}</a>
                        <span className="text-muted-foreground"> · {f.partner ?? "04"}{f.problem ? ` · ${f.problem}` : ""}</span>
                      </span>
                      {f.problem ? null : (
                        <Button type="button" size="sm" variant="outline" disabled={busy !== null} aria-label={`Read ${f.name} into the plan`} onClick={() => void readIntoPlan(f)}>
                          Read into plan
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )
            ) : null
          ) : null}
          {list && list.notRead.length > 0 ? <p className="text-sm text-muted-foreground">Not read (too many subfolders): {list.notRead.join(", ")}.</p> : null}
          {loadOn && list && list.files.length > 0 && readable.length === 0 ? <p className="text-sm text-muted-foreground">None of these are schedules (.xlsx or .pdf).</p> : null}
          {skeletonOn ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Button type="button" size="sm" variant="action" disabled={busy !== null} onClick={() => void draftSkeleton()}>
                Draft response skeleton
              </Button>
              {made ? (
                <a className="text-sm underline underline-offset-4" href={made.webUrl} target="_blank" rel="noreferrer">
                  Open {made.name}
                </a>
              ) : null}
            </div>
          ) : null}
          {message ? <p className="text-sm text-muted-foreground" role="status">{message}</p> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
