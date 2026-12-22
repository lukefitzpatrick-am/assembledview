"use client"

/**
 * Campaign path phase E: "Review" on the plan edit page, and the booking
 * warning (also on the trafficking page).
 *   - Note for each published version (switch plan_publish_note, Q318): AVA
 *     drafts it from the Changes, the person saves it or says not needed.
 *   - Upload approval (switch campaign_approval_upload, Q305): into 07. MBA & PO.
 *   - Booking before approval (switch campaign_booking_warning, Q319): a warning only.
 * Staff only; clients never see any of it.
 */
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { DateInput } from "@/components/ui/date-input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { APPROVAL_EXTENSIONS, PUBLISH_NOTE_MAX } from "@/lib/campaignPath/review"
import { melbourneParts } from "@/lib/dates/melbourne"
import { clientFeatureOn } from "@/lib/features/client"

type Published = { versionNumber: number; publishedAt: string | null; note: string | null; noteBy: string | null; avaDrafted: boolean }
type Approval = { id: number; versionNumber: number; approvedOn: string; fileName: string; webUrl: string; uploadedBy: string }
type Review = { published: Published[]; approvals: Approval[]; warning: string | null }

const base = (mba: string) => `/api/mediaplans/mba/${encodeURIComponent(mba)}/review`

async function readReview(mba: string, part: "warning" | "review"): Promise<Review | { error: string }> {
  const res = await fetch(`${base(mba)}?part=${part}`).catch(() => null)
  const body = res ? ((await res.json().catch(() => ({}))) as Partial<Review> & { error?: string }) : {}
  if (!res?.ok) return { error: body.error || "Could not load the review step." }
  return { published: body.published ?? [], approvals: body.approvals ?? [], warning: body.warning ?? null }
}

/** Q319: files in 08 while not Approved. Renders nothing otherwise. */
export function CampaignBookingWarning({ mbaNumber }: { mbaNumber: string }) {
  const on = clientFeatureOn("campaign_booking_warning")
  const [warning, setWarning] = useState<string | null>(null)
  useEffect(() => {
    if (!on) return
    let live = true
    void readReview(mbaNumber, "warning").then((r) => {
      if (live && "published" in r) setWarning(r.warning)
    })
    return () => {
      live = false
    }
  }, [on, mbaNumber])
  if (!warning) return null
  return (
    <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      {warning}
    </p>
  )
}

export function CampaignReviewButton({ mbaNumber }: { mbaNumber: string }) {
  const noteOn = clientFeatureOn("plan_publish_note")
  const approvalOn = clientFeatureOn("campaign_approval_upload")
  const [open, setOpen] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<{ versionNumber: number; note: string; ava: boolean } | null>(null)
  const [approval, setApproval] = useState<{ versionNumber: number; approvedOn: string; file: File | null }>({
    versionNumber: 0,
    approvedOn: melbourneParts(new Date()).ymd,
    file: null,
  })

  if (!noteOn && !approvalOn) return null

  const load = async () => {
    setReview(null)
    const r = await readReview(mbaNumber, "review")
    if ("error" in r) return setMessage(r.error)
    setReview(r)
    const newest = r.published[0]
    setApproval((a) => ({ ...a, versionNumber: newest?.versionNumber ?? 0 }))
    setDraft(newest && newest.note == null ? { versionNumber: newest.versionNumber, note: "", ava: false } : null)
  }

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch(base(mbaNumber), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    const out = res ? ((await res.json().catch(() => ({}))) as { note?: string; ava?: boolean; error?: string }) : {}
    return { ok: Boolean(res?.ok), ...out }
  }

  const avaDraft = async (versionNumber: number) => {
    setBusy(true)
    setMessage("AVA is reading what changed since the last version sent.")
    const out = await post({ action: "draft_note", versionNumber })
    setBusy(false)
    if (!out.ok) return setMessage(out.error || "AVA could not draft the note. Write it yourself.")
    setDraft({ versionNumber, note: out.note ?? "", ava: out.ava === true })
    setMessage(out.ava ? "AVA drafted this from the plan's changes. Check it, then save." : "This is the plain list of changes. Edit it, then save.")
  }

  const saveNote = async (versionNumber: number, note: string, avaDrafted: boolean) => {
    setBusy(true)
    const out = await post({ action: "save_note", versionNumber, note, avaDrafted })
    setBusy(false)
    if (!out.ok) return setMessage(out.error || "Could not save the note.")
    setMessage(note.trim() ? `Note saved for v${versionNumber}.` : `Saved: no note needed for v${versionNumber}.`)
    await load()
  }

  const upload = async () => {
    if (!approval.file || !approval.versionNumber) return setMessage("Pick the version and the approval file.")
    setBusy(true)
    setMessage("Saving the approval into 07. MBA & PO.")
    const form = new FormData()
    form.set("file", approval.file)
    form.set("versionNumber", String(approval.versionNumber))
    form.set("approvedOn", approval.approvedOn)
    const res = await fetch(`${base(mbaNumber)}/approval`, { method: "POST", body: form }).catch(() => null)
    const out = res ? ((await res.json().catch(() => ({}))) as { fileName?: string; error?: string }) : {}
    setBusy(false)
    if (!res?.ok) return setMessage(out.error || "Could not save the approval.")
    setApproval((a) => ({ ...a, file: null }))
    setMessage(`Saved ${out.fileName}. Set the status to Approved when you're ready.`)
    await load()
  }

  const remove = async (a: Approval) => {
    setBusy(true)
    const out = await post({ action: "archive_approval", id: a.id })
    setBusy(false)
    setMessage(out.ok ? `Removed ${a.fileName} from AV. The file stays in 07.` : out.error || "Could not remove it.")
    if (out.ok) await load()
  }

  const newest = review?.published[0]
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setOpen(true)
          setMessage("")
          void load()
        }}
      >
        Review
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Review and approval</DialogTitle>
            <DialogDescription>
              Staff only. Clients see the published plan, never these notes or approvals.
            </DialogDescription>
          </DialogHeader>
          {review && review.published.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing has been published yet. Publish a version to send it to the client first.</p>
          ) : null}

          {noteOn && newest ? (
            <section className="space-y-2" aria-labelledby="publish-note-heading">
              <h3 id="publish-note-heading" className="text-sm font-semibold">
                Note for v{newest.versionNumber}
              </h3>
              {draft?.versionNumber === newest.versionNumber ? (
                <>
                  <Textarea
                    aria-label={`Note for v${newest.versionNumber}`}
                    maxLength={PUBLISH_NOTE_MAX}
                    value={draft.note}
                    placeholder="For example: Radio down $6,000, TikTok in."
                    onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void avaDraft(newest.versionNumber)}>
                      AVA draft
                    </Button>
                    <Button type="button" size="sm" disabled={busy || !draft.note.trim()} onClick={() => void saveNote(newest.versionNumber, draft.note, draft.ava)}>
                      Save note
                    </Button>
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void saveNote(newest.versionNumber, "", false)}>
                      No note needed
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>{newest.note ? newest.note : "No note needed."}</span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDraft({ versionNumber: newest.versionNumber, note: newest.note ?? "", ava: false })}>
                    Edit
                  </Button>
                </div>
              )}
              {review && review.published.length > 1 ? (
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {review.published.slice(1).map((p) => (
                    <li key={p.versionNumber}>
                      v{p.versionNumber}: {p.note == null ? "no note" : p.note || "no note needed"}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {approvalOn && review && review.published.length > 0 ? (
            <section className="space-y-2" aria-labelledby="approval-heading">
              <h3 id="approval-heading" className="text-sm font-semibold">
                Client approval
              </h3>
              {review.approvals.length ? (
                <ul className="space-y-1 text-sm">
                  {review.approvals.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2">
                      <a className="underline underline-offset-4" href={a.webUrl} target="_blank" rel="noreferrer">
                        {a.fileName}
                      </a>
                      <span className="text-muted-foreground">v{a.versionNumber}, approved {a.approvedOn}</span>
                      <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${a.fileName} from AV`} onClick={() => void remove(a)}>
                        Remove
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No approval uploaded yet.</p>
              )}
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="text-sm">
                  Version approved
                  <select
                    className="mt-1 block w-full rounded-md border px-2 py-1"
                    value={approval.versionNumber}
                    onChange={(e) => setApproval({ ...approval, versionNumber: Number(e.target.value) })}
                  >
                    {review.published.map((p) => (
                      <option key={p.versionNumber} value={p.versionNumber}>
                        v{p.versionNumber}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm">
                  Approved on
                  <DateInput
                    className="mt-1"
                    max={melbourneParts(new Date()).ymd}
                    value={approval.approvedOn}
                    onValueChange={(v) => setApproval({ ...approval, approvedOn: v })}
                  />
                </label>
                <label className="text-sm">
                  Signed MBA or email
                  <Input
                    type="file"
                    className="mt-1"
                    accept={APPROVAL_EXTENSIONS.map((x) => `.${x}`).join(",")}
                    onChange={(e) => setApproval({ ...approval, file: e.target.files?.[0] ?? null })}
                  />
                </label>
              </div>
              <Button type="button" size="sm" disabled={busy || !approval.file} onClick={() => void upload()}>
                Upload approval to 07
              </Button>
            </section>
          ) : null}

          <p className="text-sm text-muted-foreground" role="status">
            {message}
          </p>
        </DialogContent>
      </Dialog>
    </>
  )
}
