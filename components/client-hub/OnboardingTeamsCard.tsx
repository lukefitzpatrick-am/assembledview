"use client"

import { useCallback, useEffect, useState } from "react"

import { ClientTeamPicker } from "@/components/m365/ClientTeamPicker"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { useToast } from "@/components/ui/use-toast"
import type { TeamsStep } from "@/lib/clientOnboarding/teams.server"
import { formatDateShort } from "@/lib/format/date"

const GRANT_LINE = ".\\grant-provisioning-sharepoint-write.ps1 -Apply"

/**
 * CC5a (Q538 to Q540): the Teams step on the Onboarding tab. Link the client's Team (the shared
 * picker), give AV write access to its new site once, add the missing General folders a person
 * ticks, and file the contract documents in General > 03. Contracts. AV never renames, moves or
 * deletes anything here. Making the Team itself comes later (needs the Team.Create permission).
 */
export function OnboardingTeamsCard({ clientId, onChanged }: { clientId: number; onChanged: () => void }) {
  const { toast } = useToast()
  const [step, setStep] = useState<TeamsStep | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch(`/api/clients/${clientId}/teams`, { credentials: "include", cache: "no-store" }).catch(() => null)
    if (!res?.ok) {
      setFailed(true)
      return setError("Could not load the Teams step.")
    }
    setFailed(false)
    setError(null)
    setStep((await res.json()) as TeamsStep)
  }, [clientId])

  const checkAccess = async () => {
    setBusy(true)
    await load()
    setBusy(false)
  }

  useEffect(() => {
    void load()
  }, [load])

  const send = async (body: Record<string, unknown>, done: (json: Record<string, unknown>) => void) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/clients/${clientId}/teams`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
      if (!res.ok) setError(typeof json.error === "string" ? json.error : "Not done. Try again.")
      else done(json)
      await load()
      onChanged()
    } catch {
      setError("Not done. Check your connection and try again.")
    } finally {
      setBusy(false)
    }
  }

  const general = step?.general ?? null
  const missing = general?.ok ? general.missing : []
  const live = ticked.filter((n) => missing.includes(n))
  const noAccess = general !== null && !general.ok && general.status === 403

  return (
    <section className="space-y-4 rounded-card border border-border bg-card p-4" aria-label="Teams">
      <div>
        <h3 className="text-sm font-semibold">Teams</h3>
        <p className="text-sm text-muted-foreground">
          The client&apos;s Team &quot;Name-code&quot; with its General folders. Make the Team in Teams, link it here, then AV adds the
          folders you tick and files the contract documents.
        </p>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!step ? (
        failed ? (
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )
      ) : !step.code ? (
        <p className="text-sm text-muted-foreground">This client has no code yet, so it can&apos;t be linked to a Team.</p>
      ) : !step.team ? (
        <div className="space-y-2">
          <p className="text-sm">
            1. In Teams, make the Team named &quot;Client name-{step.code}&quot;, so its site is /sites/cli-{step.code}.
          </p>
          <p className="text-sm">2. Link it here:</p>
          <ClientTeamPicker code={step.code} onLinked={() => void load().then(onChanged)} />
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">
            Linked to{" "}
            {step.team.webUrl ? (
              <a className="underline underline-offset-4" href={step.team.webUrl} target="_blank" rel="noreferrer">
                {step.team.name}
              </a>
            ) : (
              step.team.name
            )}
            .
          </p>

          {general && !general.ok ? (
            <div className="space-y-2 rounded-card border border-border p-3">
              <p className="text-sm">AV can&apos;t open this client&apos;s General folder yet: {general.error}</p>
              {noAccess ? (
                <p className="text-sm text-muted-foreground">
                  A new Team&apos;s site needs write access for AV once. Someone with the SharePoint admin role runs the grant script used for
                  the other client sites (it covers every /sites/cli- site) in PowerShell, from the folder that holds it, then presses Check
                  access:
                </p>
              ) : null}
              {noAccess ? <pre className="overflow-x-auto rounded-card bg-muted p-2 text-xs">{GRANT_LINE}</pre> : null}
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void checkAccess()}>
                {noAccess ? "Check access" : "Check again"}
              </Button>
            </div>
          ) : null}

          {general?.ok ? (
            <div className="space-y-2">
              <p className="text-sm">
                General folders: {general.have} of {general.total} there.{" "}
                <a className="underline underline-offset-4" href={general.webUrl} target="_blank" rel="noreferrer">
                  Open General
                </a>
              </p>
              {missing.length ? (
                <>
                  <ul className="space-y-1">
                    {missing.map((name) => (
                      <li key={name} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          id={`gen-${name}`}
                          checked={ticked.includes(name)}
                          onCheckedChange={(v) => setTicked((t) => (v === true ? [...t.filter((n) => n !== name), name] : t.filter((n) => n !== name)))}
                        />
                        <label htmlFor={`gen-${name}`}>{name}</label>
                      </li>
                    ))}
                  </ul>
                  <Button
                    size="sm"
                    disabled={busy || live.length === 0}
                    onClick={() =>
                      void send({ action: "folders", names: live }, (json) => {
                        setTicked([])
                        const made = Array.isArray(json.made) ? json.made.length : 0
                        toast({ title: made ? `Added ${made} folder${made === 1 ? "" : "s"}` : "Nothing needed adding" })
                      })
                    }
                  >
                    Add ticked folders
                  </Button>
                </>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void send({ action: "file_contracts" }, (json) => {
                      const filed = Array.isArray(json.filed) ? json.filed.length : 0
                      const kept = Array.isArray(json.kept) ? json.kept.length : 0
                      toast({ title: `Filed ${filed} in 03. Contracts${kept ? `, ${kept} already there` : ""}` })
                    })
                  }
                >
                  File contract documents
                </Button>
                {step.lastFiled ? (
                  <span className="text-xs text-muted-foreground">
                    Last filed {formatDateShort(step.lastFiled.at)}
                    {step.lastFiled.by ? ` by ${step.lastFiled.by}` : ""}
                    {step.lastFiled.detail ? ` (${step.lastFiled.detail})` : ""}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
