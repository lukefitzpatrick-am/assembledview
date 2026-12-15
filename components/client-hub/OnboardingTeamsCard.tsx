"use client"

import { useCallback, useEffect, useState } from "react"

import { ClientTeamPicker } from "@/components/m365/ClientTeamPicker"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Combobox } from "@/components/ui/combobox"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import type { TeamsStep } from "@/lib/clientOnboarding/teams.server"
import { formatDateShort } from "@/lib/format/date"

const GRANT_LINE = ".\\grant-provisioning-sharepoint-write.ps1 -Apply"
/** Microsoft takes at most 20 owners and members together when it makes the group. */
const MAX_PEOPLE = 20

type Staff = { email: string; name: string }

/** Chips plus an add box, from the Tasks > Team roster (Q425). */
function PeoplePicker({ id, label, people, staff, others, full, onChange }: { id: string; label: string; people: string[]; staff: Staff[]; others: string[]; full: boolean; onChange: (p: string[]) => void }) {
  const name = (e: string) => staff.find((s) => s.email === e)?.name ?? e
  const options = staff.filter((s) => !people.includes(s.email) && !others.includes(s.email)).map((s) => ({ value: s.email, label: s.name, keywords: s.email }))
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Combobox id={id} options={options} value="" disabled={full} onValueChange={(v) => v && onChange([...people, v])} placeholder="Add a person" searchPlaceholder="Type a name" />
      {people.length ? (
        <ul className="flex flex-wrap gap-2 pt-1" aria-label={label}>
          {people.map((p) => (
            <li key={p} className="flex items-center gap-1 rounded-full border border-border bg-muted py-0.5 pl-3 pr-1 text-[13px]">
              {name(p)}
              <Button type="button" variant="ghost" size="sm" className="h-6 px-2" aria-label={`Remove ${name(p)}`} onClick={() => onChange(people.filter((x) => x !== p))}>
                ×
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/**
 * CC5a (Q538 to Q540): the Teams step on the Onboarding tab. Link the client's Team (the shared
 * picker), give AV write access to its new site once, add the missing General folders a person
 * ticks, and file the contract documents in General > 03. Contracts. AV never renames, moves or
 * deletes anything here. CC5b: AV makes the Team itself (owners, members, private or public) and
 * copies a won opportunity's pitch files into General > 02. Pitch.
 */
export function OnboardingTeamsCard({ clientId, staff = [], onChanged }: { clientId: number; staff?: Staff[]; onChanged: () => void }) {
  const { toast } = useToast()
  const [step, setStep] = useState<TeamsStep | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [owners, setOwners] = useState<string[] | null>(null)
  const [members, setMembers] = useState<string[]>([])
  const [isPublic, setIsPublic] = useState(false)
  const [notes, setNotes] = useState<string[]>([])

  const load = useCallback(async () => {
    const res = await fetch(`/api/clients/${clientId}/teams`, { credentials: "include", cache: "no-store" }).catch(() => null)
    if (!res?.ok) {
      setFailed(true)
      return setError("Could not load the Teams step.")
    }
    setFailed(false)
    setError(null)
    const next = (await res.json()) as TeamsStep
    setStep(next)
    // Seed once, so removing the last owner leaves the list empty.
    setOwners((o) => o ?? next.suggestedOwners)
  }, [clientId])

  const checkAccess = async () => {
    setNotes([])
    setBusy(true)
    await load()
    setBusy(false)
  }

  useEffect(() => {
    void load()
  }, [load])

  const send = async (body: Record<string, unknown>, done: (json: Record<string, unknown>) => void) => {
    setNotes([])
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
  const ownerList = owners ?? []
  const tooMany = ownerList.length + members.length >= MAX_PEOPLE

  return (
    <section className="space-y-4 rounded-card border border-border bg-card p-4" aria-label="Teams">
      <div>
        <h3 className="text-sm font-semibold">Teams</h3>
        <p className="text-sm text-muted-foreground">
          The client&apos;s Team &quot;Name-code&quot; with its General folders. AV makes the Team, then adds the folders you tick, files
          the contract documents and copies the pitch files.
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
        <div className="space-y-3">
          <p className="text-sm">
            AV makes the Team <span className="font-medium">{(step.clientName || step.code) + "-" + step.code}</span> with its site at
            /sites/cli-{step.code}. Private unless you tick Public.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <PeoplePicker id="team-owners" label="Owners" people={ownerList} staff={staff} others={members} full={tooMany} onChange={setOwners} />
            <PeoplePicker id="team-members" label="Members" people={members} staff={staff} others={ownerList} full={tooMany} onChange={setMembers} />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Checkbox id="team-public" checked={isPublic} onCheckedChange={(v) => setIsPublic(v === true)} />
            <label htmlFor="team-public">Public: every Assembled Media staff member can find and join it</label>
          </div>
          <p className="text-xs text-muted-foreground">Up to {MAX_PEOPLE} people when the Team is made. Add more in Teams afterwards.</p>
          <Button
            size="sm"
            disabled={busy || ownerList.length === 0}
            onClick={() =>
              void send({ action: "make_team", owners: ownerList, members, isPublic }, (json) => {
                const access = json.access
                toast({ title: json.already ? "The Team was already there and is linked" : "Team made and linked" })
                setNotes(
                  access === "site_pending"
                    ? ["Microsoft is still making the Team's site. Press Check access in a few minutes."]
                    : access === "needs_grant"
                      ? ["The Team's site needs AV's write access once: run the grant line below, then press Check access."]
                      : [],
                )
              })
            }
          >
            {busy ? "Making the Team, this can take a minute" : "Make the Team"}
          </Button>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Already made in Teams? Link it instead</summary>
            <div className="pt-2">
              <ClientTeamPicker code={step.code} onLinked={() => void load().then(onChanged)} />
            </div>
          </details>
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

          {notes.map((n) => (
            <p key={n} className="text-sm text-muted-foreground">
              {n}
            </p>
          ))}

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
              {step.opportunity ? (
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void send({ action: "copy_pitch" }, (json) => {
                        const copied = Array.isArray(json.copied) ? (json.copied as string[]) : []
                        const byHand = Array.isArray(json.byHand) ? (json.byHand as string[]) : []
                        toast({ title: copied.length ? "Pitch files copied or copying" : "Nothing to copy" })
                        setNotes([
                          ...(json.pending ? ["Microsoft copies in the background. The files appear in General > 02. Pitch within a few minutes."] : []),
                          ...copied.map((c) => `Copied: ${c}`),
                          ...byHand,
                        ])
                      })
                    }
                  >
                    Copy pitch files from {step.opportunity.name}
                  </Button>
                  {step.lastCopied ? (
                    <span className="text-xs text-muted-foreground">
                      Last copied {formatDateShort(step.lastCopied.at)}
                      {step.lastCopied.by ? ` by ${step.lastCopied.by}` : ""}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
