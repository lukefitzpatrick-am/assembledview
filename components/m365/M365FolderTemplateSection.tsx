"use client"

/**
 * Folder templates (admins): one folder per line. Saving keeps the old list as history.
 * kind "campaign" (phase 1): a new campaign channel's folders. kind "client_general"
 * (Q499, switch m365_client_general_check): the folders a client's General channel should hold.
 */
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { clientFeatureOn } from "@/lib/features/client"

const COPY = {
  campaign: {
    title: "Campaign folder template",
    intro: "The folders AV makes inside a new campaign's channel folder, one per line, in order. Changing it never touches campaigns already set up.",
    label: "Campaign folders, one per line",
    saved: "Saved. New campaigns get these folders; existing ones don't change.",
  },
  client_general: {
    title: "General folder template",
    intro:
      "The folders every client's General channel should hold, one per line. The client hub shows which are missing and adds only the ones a person ticks. Client extra folders are never touched.",
    label: "General folders, one per line",
    saved: "Saved. The client hub checks General against this list.",
  },
} as const

export function M365FolderTemplateSection({ kind = "campaign" }: { kind?: keyof typeof COPY }) {
  if (kind === "client_general" && !clientFeatureOn("m365_client_general_check")) return null
  return <TemplateEditor kind={kind} />
}

function TemplateEditor({ kind }: { kind: keyof typeof COPY }) {
  const copy = COPY[kind]
  const [text, setText] = useState<string | null>(null)
  const [savedBy, setSavedBy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/m365-links/template?kind=${kind}`).catch(() => null)
    const body = (await res?.json().catch(() => null)) as { folders?: string[]; savedBy?: string; savedAt?: string; error?: string } | null
    if (res?.ok && body?.folders) {
      setText(body.folders.join("\n"))
      setSavedBy(`${body.savedBy} on ${body.savedAt?.slice(0, 10)}`)
    } else {
      setText(null)
      setMessage(body?.error ?? null)
    }
  }, [kind])

  useEffect(() => {
    void load()
  }, [load])

  async function save() {
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/template", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, folders: (text ?? "").split("\n") }),
    }).catch(() => null)
    const body = (await res?.json().catch(() => null)) as { error?: string } | null
    if (!res?.ok) return setMessage(body?.error ?? "Could not save.")
    setMessage(copy.saved)
    void load()
  }

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-medium text-foreground">{copy.title}</h2>
      <p className="text-sm text-muted-foreground">
        {copy.intro}
        {savedBy ? ` Last saved by ${savedBy}.` : ""}
      </p>
      {text === null ? (
        message ? <p className="text-sm text-muted-foreground">{message}</p> : null
      ) : (
        <>
          <Textarea aria-label={copy.label} value={text} onChange={(e) => setText(e.target.value)} rows={14} className="max-w-xl font-mono text-sm" />
          <div className="flex items-center gap-3">
            <Button size="sm" variant="action" onClick={save}>
              Save template
            </Button>
            {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
          </div>
        </>
      )}
    </section>
  )
}
