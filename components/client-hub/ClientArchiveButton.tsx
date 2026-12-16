"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { StatusPill } from "@/components/ui/status-pill"
import { Textarea } from "@/components/ui/textarea"
import { archiveRefusal, type ArchiveCheck } from "@/lib/clients/archive"
import { formatDateShort } from "@/lib/format/date"

type Archived = { at: string; by: string | null; reason: string | null }

/**
 * Archive or restore a client from its hub page (Q705-714). Archiving is refused while a
 * campaign is live or to come, or an invoice is unpaid. Every press is in the audit log.
 */
export function ClientArchiveButton({
  clientId,
  clientName,
  archived,
  teamArchiveOn = null,
}: {
  clientId: number
  clientName: string
  archived: Archived | null
  /** Q708: the date its linked Microsoft 365 Team is archived, when it has one. */
  teamArchiveOn?: string | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [check, setCheck] = useState<ArchiveCheck | null>(null)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const url = `/api/clients/${clientId}/archive`

  useEffect(() => {
    if (!open || archived) return
    setCheck(null)
    setError(null)
    fetch(url, { credentials: "include" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((json: { check?: ArchiveCheck | null }) => setCheck(json.check ?? null))
      .catch(() => setError("Could not check this client's campaigns and invoices. Try again."))
  }, [open, archived, url])

  const send = async (action: "archive" | "restore") => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      })
      const json = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) return setError(json.error ?? "Not saved. Try again.")
      setOpen(false)
      router.refresh()
    } catch {
      setError("Not saved. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  if (archived) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <StatusPill tone="cancelled" size="sm" label="Archived" />
        <span>
          {formatDateShort(archived.at)}
          {archived.by ? ` by ${archived.by}` : ""}
          {archived.reason ? `: ${archived.reason}` : ""}
          {teamArchiveOn ? `. Team archives ${formatDateShort(teamArchiveOn)}` : ""}
        </span>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void send("restore")}>
          Restore
        </Button>
        {error ? (
          <span role="alert" className="text-status-critical-fg">
            {error}
          </span>
        ) : null}
      </span>
    )
  }

  const refusal = check ? archiveRefusal(check) : null
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Archive
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Archive {clientName}</DialogTitle>
          <DialogDescription>Nothing is deleted. Restore brings everything back.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div>
            <p className="font-medium">What stops</p>
            <ul className="list-disc pl-5 text-muted-foreground">
              <li>New plans and new campaigns for this client</li>
              <li>Showing in pickers, the sidebar and the Clients list counters</li>
              <li>Roz website checks</li>
              <li>60 days later its Microsoft 365 Team is archived: read only, nothing deleted</li>
            </ul>
          </div>
          <div>
            <p className="font-medium">What keeps working</p>
            <ul className="list-disc pl-5 text-muted-foreground">
              <li>Every plan and plan version, dashboards and delivery data</li>
              <li>Invoices, Xero matching and finance reports</li>
              <li>The client&apos;s own logins</li>
              <li>Restore within 60 days and the Team is untouched; restore later and it is unarchived the next morning</li>
            </ul>
          </div>
          {!check && !error ? <p className="text-muted-foreground">Checking campaigns and invoices…</p> : null}
          {refusal ? (
            <p role="alert" className="text-status-critical-fg">
              {refusal}
            </p>
          ) : null}
          <div className="space-y-1">
            <Label htmlFor="archive-reason">Reason</Label>
            <Textarea
              id="archive-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example: contract ended June 2026"
            />
          </div>
          {error ? (
            <p role="alert" className="text-status-critical-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button disabled={busy || !check || Boolean(refusal) || !reason.trim()} onClick={() => void send("archive")}>
              Archive client
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
