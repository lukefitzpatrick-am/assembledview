"use client"

/** Campaign folder template (phase 1, admins): one folder per line. Saving keeps the old list as history. */
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

export function M365FolderTemplateSection() {
  const [text, setText] = useState<string | null>(null)
  const [savedBy, setSavedBy] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function load() {
    const res = await fetch("/api/admin/m365-links/template").catch(() => null)
    const body = (await res?.json().catch(() => null)) as { folders?: string[]; savedBy?: string; savedAt?: string; error?: string } | null
    if (res?.ok && body?.folders) {
      setText(body.folders.join("\n"))
      setSavedBy(`${body.savedBy} on ${body.savedAt?.slice(0, 10)}`)
    } else {
      setText(null)
      setMessage(body?.error ?? null)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  async function save() {
    setMessage(null)
    const res = await fetch("/api/admin/m365-links/template", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folders: (text ?? "").split("\n") }),
    }).catch(() => null)
    const body = (await res?.json().catch(() => null)) as { error?: string } | null
    if (!res?.ok) return setMessage(body?.error ?? "Could not save.")
    setMessage("Saved. New campaigns get these folders; existing ones don't change.")
    void load()
  }

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-medium text-foreground">Campaign folder template</h2>
      <p className="text-sm text-muted-foreground">
        The folders AV makes inside a new campaign&apos;s channel folder, one per line, in order. Changing it never touches campaigns
        already set up.{savedBy ? ` Last saved by ${savedBy}.` : ""}
      </p>
      {text === null ? (
        message ? <p className="text-sm text-muted-foreground">{message}</p> : null
      ) : (
        <>
          <Textarea aria-label="Campaign folders, one per line" value={text} onChange={(e) => setText(e.target.value)} rows={14} className="max-w-xl font-mono text-sm" />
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
