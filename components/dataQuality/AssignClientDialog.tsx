"use client"

import { useEffect, useId, useState } from "react"

import { Button } from "@/components/ui/button"
import { Combobox, ComboboxModalProvider } from "@/components/ui/combobox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { activeClients } from "@/lib/clients/archive"
import type { PlatformAccountPlatform } from "@/lib/clients/platformAccounts"
import type { AssignedAccount } from "@/lib/dataQuality/connectedClients"

export type AssignTarget = {
  platform: PlatformAccountPlatform
  /** The account id, or the advertiser name for DV360 and CM360. */
  accountRef: string
  /** The account's name (else its id): saved as the row's label. */
  label: string
  /** The id shown beside the name, when there is both. */
  idText: string | null
  sourceLabel: string
  assigned?: AssignedAccount
}

export const accountText = (t: Pick<AssignTarget, "label" | "idText">) => (t.idText ? `${t.label} ${t.idText}` : t.label)

type Option = { value: string; label: string }

async function errorText(r: Response): Promise<string> {
  const body = (await r.json().catch(() => null)) as { error?: string } | null
  return body?.error || `Couldn't save (${r.status}). Try again.`
}

/**
 * Assign the client an ad account belongs to, from Data quality > Connected
 * clients (Luke 20 Dec). Saved as one of the client's Platform accounts
 * (`/api/clients/[id]/platform-accounts`, the same rows as the client page),
 * so it is remembered: an unmatched row from this account shows the client
 * from then on. Changing the client deactivates the old row first; one active
 * row per account.
 */
export function AssignClientDialog({ target, onClose, onSaved }: { target: AssignTarget | null; onClose: () => void; onSaved: () => void }) {
  const ids = { client: useId(), error: useId() }
  const [clients, setClients] = useState<Option[] | null>(null)
  const [client, setClient] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The saved row as this dialog knows it: cleared once Change has removed it, so a failed save never removes it twice.
  const [assigned, setAssigned] = useState<AssignedAccount | undefined>(undefined)

  useEffect(() => {
    if (!target) return
    setAssigned(target.assigned)
    setClient(target.assigned ? String(target.assigned.clientId) : "")
    setError(null)
  }, [target])

  useEffect(() => {
    if (!target || clients) return
    let live = true
    fetch("/api/clients", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((rows: unknown) => {
        if (!live) return
        const list = activeClients(Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [])
          .map((c) => ({ value: String(c.id), label: String(c.mp_client_name || `Client ${c.id}`) }))
          .sort((a, b) => a.label.localeCompare(b.label, "en-AU", { sensitivity: "base" }))
        setClients(list)
      })
      .catch(() => live && setError("The client list didn't load. Close and try again."))
    return () => {
      live = false
    }
  }, [target, clients])

  /** Change is two steps (remove the old row, add the new one); once the old row is gone this dialog forgets it. */
  const removeOld = async (): Promise<boolean> => {
    if (!assigned) return true
    const r = await fetch(`/api/clients/${assigned.clientId}/platform-accounts`, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: assigned.id, active: false }),
    })
    if (!r.ok) {
      setError(await errorText(r))
      return false
    }
    setAssigned(undefined)
    onSaved()
    return true
  }

  const save = async (remove: boolean) => {
    if (!target) return
    setBusy(true)
    setError(null)
    try {
      const hadClient = Boolean(assigned)
      if (!(await removeOld())) return
      if (!remove) {
        const r = await fetch(`/api/clients/${client}/platform-accounts`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ platform: target.platform, accountRef: target.accountRef, label: target.label }),
        })
        if (!r.ok) {
          const why = await errorText(r)
          setError(hadClient ? `${why} The old client was removed, so this account has no client now.` : why)
          return
        }
        onSaved()
      }
      onClose()
    } catch {
      setError("Couldn't reach the server. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const same = Boolean(assigned && String(assigned.clientId) === client)

  return (
    <Dialog open={target != null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{assigned ? "Change the client" : "Assign a client"}</DialogTitle>
          <DialogDescription>
            {target ? `${target.sourceLabel} account ${accountText(target)}. ` : ""}
            Saved to the client&apos;s Platform accounts, so this account shows under the client from now on.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="min-w-0 space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (client && !same) void save(false)
          }}
        >
          <ComboboxModalProvider>
            <div className="space-y-1">
              <Label htmlFor={ids.client}>Client</Label>
              <Combobox
                id={ids.client}
                className="min-w-0"
                buttonClassName="min-w-0"
                options={clients ?? []}
                value={client}
                onValueChange={(v) => {
                  setClient(v)
                  setError(null)
                }}
                placeholder={clients ? "Pick the client" : "Loading clients"}
                searchPlaceholder="Search clients"
                emptyText="No client matches."
                disabled={!clients || busy}
                aria-describedby={error ? ids.error : undefined}
                aria-invalid={error ? true : undefined}
              />
            </div>
          </ComboboxModalProvider>
          {error ? (
            <p id={ids.error} role="alert" className="text-sm text-tone-critical-fg">
              {error}
            </p>
          ) : null}
          <DialogFooter className="flex-wrap gap-2">
            {assigned ? (
              <Button type="button" variant="outline" className="mr-auto" disabled={busy} onClick={() => void save(true)}>
                Remove client
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="action" disabled={busy || !client || same}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
