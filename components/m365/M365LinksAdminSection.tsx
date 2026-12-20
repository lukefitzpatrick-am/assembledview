"use client"

/**
 * Microsoft 365 links (phase 0, admins). Scan reads Microsoft 365 and
 * stores the obvious matches; a person links the rest here. Nothing on this
 * section changes anything in Microsoft 365.
 */
import { useCallback, useEffect, useState } from "react"
import { fileHeldBriefs } from "@/components/campaignSetup/fileHeldBriefs"
import { CampaignFolderCheck } from "@/components/m365/CampaignFolderCheck"
import { TeamClientPicker } from "@/components/m365/ClientTeamPicker"
import { LinkPicker, type PickItem } from "@/components/m365/LinkPicker"
import { CreateCampaignFromChannel } from "@/components/m365/CreateCampaignFromChannel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { clientFeatureOn } from "@/lib/features/client"
import type { GraphTeam, UnmatchedFolder } from "@/lib/m365/links/match"
import type { ScanReport } from "@/lib/m365/links/scan"

type LinkRow = {
  id: number
  recordType: "client" | "campaign" | "not_a_campaign" | "not_a_client"
  recordKey: string
  clientCode: string | null
  name: string
  webUrl: string
  channelWebUrl: string | null
  linkedBy: string
  status?: string
  lastError?: string | null
}

const REASON: Record<UnmatchedFolder["reason"], string> = {
  no_mba_in_name: "No MBA number in the name",
  mba_not_in_av: "MBA number not in AV",
  same_mba_twice: "Two folders end with this MBA",
  campaign_already_linked: "Campaign already linked",
}

async function call(url: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, body === undefined ? undefined : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
  return { ok: res.ok, data }
}

export function M365LinksAdminSection() {
  const [links, setLinks] = useState<LinkRow[] | null>(null)
  const [notReady, setNotReady] = useState<string | null>(null)
  const [report, setReport] = useState<(ScanReport & { stored: number }) | null>(null)
  const [scans, setScans] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { ok, data } = await call("/api/admin/m365-links")
    if (ok) {
      setLinks((data.links as LinkRow[]) ?? [])
      setNotReady(null)
    } else {
      setLinks(null)
      setNotReady(String(data.error ?? "Could not read the links."))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function scan() {
    unlinkedCache.clear()
    setBusy(true)
    setMessage(null)
    const { ok, data } = await call("/api/admin/m365-links/scan", {})
    setBusy(false)
    if (!ok) return setMessage(String(data.error ?? "The scan failed."))
    const r = data as unknown as ScanReport & { stored: number }
    setReport(r)
    setScans((n) => n + 1)
    setMessage(`Scan done: ${r.teamsSeen} Teams read, ${r.stored} new links stored.`)
    void load()
  }

  async function save(body: Record<string, unknown>, onDone?: () => void) {
    // Any link or unlink changes which campaigns the picker offers.
    unlinkedCache.clear()
    setMessage(null)
    const { ok, data } = await call("/api/admin/m365-links", body)
    if (!ok) return setMessage(String(data.error ?? "Could not save."))
    onDone?.()
    void load()
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-medium text-foreground">Microsoft 365 links</h2>
        <Button size="sm" variant="action" onClick={scan} disabled={busy || notReady !== null}>
          {busy ? "Reading Microsoft 365…" : "Scan Microsoft 365"}
        </Button>
        {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
      </div>
      <p className="text-sm text-muted-foreground">
        Reads Teams, channels and the top folders of each client library, and links the ones that match AV.
        It never creates, moves, renames or deletes anything in Microsoft 365, and never replaces a link
        someone made.
      </p>
      <p className="text-sm text-muted-foreground">
        Not read yet: campaign folders kept inside the General folder (Humanforce, Treasury Wine Collective) or two levels down
        (legalsuper). Link those campaigns by hand for now.
      </p>
      {notReady ? <p className="text-sm text-muted-foreground">{notReady}</p> : null}

      {report ? (
        <>
          {report.errors.length ? (
            <ul className="space-y-1 text-sm text-muted-foreground">
              {groupErrors(report.errors).map((g) => (
                <li key={g.message}>
                  Could not read {g.teams.length === 1 ? g.teams[0] : `${g.teams.length} Teams`}: {g.message}
                  {g.teams.length > 1 ? <span className="block text-xs">{g.teams.join(", ")}</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          <UnmatchedTeams key={`t${scans}`} teams={report.unmatchedTeams} onLink={save} reload={load} />
          <UnmatchedFolders key={`f${scans}`} folders={report.unmatchedFolders} onLink={save} reload={load} />
          {report.avClientsWithoutTeam.length ? (
            <p className="text-sm text-muted-foreground">
              AV clients with no Team found: <span className="font-mono">{report.avClientsWithoutTeam.join(", ")}</span>
            </p>
          ) : null}
        </>
      ) : null}

      {links ? <ActiveLinks links={links} onUnlink={(id) => save({ action: "unlink", id })} /> : null}
    </section>
  )
}

/** One line per distinct failure: the same error on many sites reads once, with the Teams listed under it. */
function groupErrors(errors: ScanReport["errors"]): { message: string; teams: string[] }[] {
  const groups = new Map<string, string[]>()
  for (const e of errors) {
    const key = e.message.replace(/\/sites\/[A-Za-z0-9._-]+/g, "/sites/…")
    groups.set(key, [...(groups.get(key) ?? []), e.teamName])
  }
  return [...groups].map(([message, teams]) => ({ message, teams }))
}

type OnLink = (body: Record<string, unknown>, onDone?: () => void) => Promise<void>

function UnmatchedTeams({ teams, onLink, reload }: { teams: GraphTeam[]; onLink: OnLink; reload: () => Promise<void> }) {
  const [done, setDone] = useState<Set<string>>(new Set())
  const left = teams.filter((t) => !done.has(t.id))
  if (!left.length) return null
  return (
    <div className="space-y-2">
      <h3 className="text-base font-medium text-foreground">Teams with no client code ({left.length})</h3>
      <p className="text-sm text-muted-foreground">
        {clientFeatureOn("m365_link_picker")
          ? "Press Link to a client and pick the AV client the Team belongs to. "
          : "Type the AV client code and paste the Team's SharePoint site address (for example the address ending /sites/cli-krusty), then Link. "}
        For a Team that is not a client (Assembled Media, New Business), press Not a client and the scan stops listing it.
      </p>
      <div className="overflow-x-auto rounded-card border border-border bg-card shadow-e1">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Team</TableHead>
              <TableHead>Client code</TableHead>
              <TableHead>Site address</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {left.map((t) => (
              <TeamRow key={t.id} team={t} onLink={onLink} reload={reload} onDone={() => setDone((s) => new Set(s).add(t.id))} />
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function TeamRow({ team, onLink, onDone, reload }: { team: GraphTeam; onLink: OnLink; onDone: () => void; reload: () => Promise<void> }) {
  if (clientFeatureOn("m365_link_picker")) {
    return (
      <TableRow>
        <TableCell>{team.displayName}</TableCell>
        <TableCell colSpan={2}>
          <TeamClientPicker
            teamId={team.id}
            teamName={team.displayName}
            onLinked={() => {
              unlinkedCache.clear()
              onDone()
              void reload()
            }}
          />
        </TableCell>
        <TableCell>
          <Button size="sm" variant="ghost" onClick={() => onLink({ action: "hide_team", teamId: team.id, name: team.displayName }, onDone)}>
            Not a client
          </Button>
        </TableCell>
      </TableRow>
    )
  }
  return <TypedTeamRow team={team} onLink={onLink} onDone={onDone} />
}

/** Before m365_link_picker: type the code and paste the site address. */
function TypedTeamRow({ team, onLink, onDone }: { team: GraphTeam; onLink: OnLink; onDone: () => void }) {
  const [code, setCode] = useState("")
  const [site, setSite] = useState("")
  return (
    <TableRow>
      <TableCell>{team.displayName}</TableCell>
      <TableCell>
        <Input aria-label={`Client code for ${team.displayName}`} value={code} onChange={(e) => setCode(e.target.value)} className="h-9 w-28" />
      </TableCell>
      <TableCell>
        <Input aria-label={`Site address for ${team.displayName}`} value={site} onChange={(e) => setSite(e.target.value)} className="h-9 min-w-[18rem]" />
      </TableCell>
      <TableCell className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={!code.trim() || !site.trim()}
          onClick={() =>
            onLink(
              { action: "link", recordType: "client", recordKey: code, clientCode: code, teamId: team.id, name: team.displayName, webUrl: site },
              onDone,
            )
          }
        >
          Link
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onLink({ action: "hide_team", teamId: team.id, name: team.displayName }, onDone)}>
          Not a client
        </Button>
      </TableCell>
    </TableRow>
  )
}

function UnmatchedFolders({ folders, onLink, reload }: { folders: UnmatchedFolder[]; onLink: OnLink; reload: () => Promise<void> }) {
  const [done, setDone] = useState<Set<string>>(new Set())
  const left = folders.filter((f) => !done.has(f.folder.id))
  if (!left.length) return null
  return (
    <div className="space-y-2">
      <h3 className="text-base font-medium text-foreground">Folders not linked to a campaign ({left.length})</h3>
      <p className="text-sm text-muted-foreground">
        Pick or type the campaign&apos;s MBA number and Link, make a new AV campaign from the channel, or mark the folder &quot;Not
        a campaign&quot; so the scan stops listing it.
      </p>
      <div className="overflow-x-auto rounded-card border border-border bg-card shadow-e1">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead>Folder</TableHead>
              <TableHead>Why</TableHead>
              <TableHead>MBA number</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {left.map((f) => (
              <FolderRow key={f.folder.id} f={f} onLink={onLink} reload={reload} onDone={() => setDone((s) => new Set(s).add(f.folder.id))} />
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

/** The client's campaigns with no link yet, read once per client code while the page is open. */
const unlinkedCache = new Map<string, Promise<{ mba: string; name: string }[]>>()
function unlinkedCampaigns(code: string) {
  let p = unlinkedCache.get(code)
  if (!p) {
    p = call(`/api/admin/m365-links?unlinkedFor=${encodeURIComponent(code)}`).then((r) => {
      // A failed read is not kept: the next focus tries again.
      if (!r.ok) unlinkedCache.delete(code)
      return r.ok ? ((r.data.campaigns as { mba: string; name: string }[]) ?? []) : []
    })
    unlinkedCache.set(code, p)
  }
  return p
}

function FolderRow({ f, onLink, onDone, reload }: { f: UnmatchedFolder; onLink: OnLink; onDone: () => void; reload: () => Promise<void> }) {
  const [mba, setMba] = useState(f.mbaInName ?? "")
  const [options, setOptions] = useState<{ mba: string; name: string }[]>([])
  const listId = `unlinked-${f.folder.id}`
  const linked = (key: string) => () => {
    unlinkedCache.delete(f.code)
    // A campaign made by Create campaign may hold brief files: file them into this channel now.
    if (clientFeatureOn("campaign_shell_create")) void fileHeldBriefs(key).catch(() => null)
    onDone()
  }
  const base = {
    action: "link",
    clientCode: f.code,
    teamId: f.teamId,
    channelId: f.channel?.id ?? null,
    driveId: f.folder.driveId || null,
    itemId: f.folder.id,
    name: f.folder.name,
    webUrl: f.folder.webUrl,
    channelWebUrl: f.channel?.webUrl ?? null,
  }
  return (
    <TableRow>
      <TableCell className="font-mono text-sm">{f.code}</TableCell>
      <TableCell>
        <a href={f.folder.webUrl} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
          {f.folder.name}
        </a>
      </TableCell>
      <TableCell>
        <Badge variant="neutral" size="sm">{REASON[f.reason]}</Badge>
      </TableCell>
      {clientFeatureOn("m365_link_picker") ? (
        <TableCell colSpan={2}>
          <div className="flex flex-wrap items-start gap-2">
            <LinkPicker
              title={`Link "${f.folder.name}" to a campaign`}
              openLabel="Link to a campaign"
              searchLabel="Search campaigns by name or MBA"
              emptyText={`No ${f.code} campaigns without a link.`}
              load={async () =>
                (await unlinkedCampaigns(f.code)).map(
                  (o): PickItem => ({ id: o.mba, name: o.name || o.mba, detail: o.mba, best: Boolean(f.mbaInName && o.mba.toLowerCase() === f.mbaInName.toLowerCase()) }),
                )
              }
              onPick={async (o) => {
                const { ok, data } = await call("/api/admin/m365-links", { ...base, recordType: "campaign", recordKey: o.id })
                if (!ok) return String(data.error ?? "Could not link.")
                linked(o.id)()
                void reload()
                return null
              }}
            />
            {clientFeatureOn("campaign_shell_create") ? <CreateCampaignFromChannel f={f} onDone={onDone} /> : null}
            <Button size="sm" variant="ghost" onClick={() => onLink({ ...base, recordType: "not_a_campaign" }, onDone)}>
              Not a campaign
            </Button>
          </div>
        </TableCell>
      ) : (
        <TypedFolderCells f={f} mba={mba} setMba={setMba} options={options} setOptions={setOptions} listId={listId} base={base} onLink={onLink} onDone={onDone} linked={linked} />
      )}
    </TableRow>
  )
}

type FolderBase = Record<string, unknown>

/** Before m365_link_picker: type or pick the MBA in a plain field. */
function TypedFolderCells({
  f,
  mba,
  setMba,
  options,
  setOptions,
  listId,
  base,
  onLink,
  onDone,
  linked,
}: {
  f: UnmatchedFolder
  mba: string
  setMba: (v: string) => void
  options: { mba: string; name: string }[]
  setOptions: (o: { mba: string; name: string }[]) => void
  listId: string
  base: FolderBase
  onLink: OnLink
  onDone: () => void
  linked: (key: string) => () => void
}) {
  return (
    <>
      <TableCell>
        <Input
          aria-label={`MBA number for ${f.folder.name}`}
          value={mba}
          onChange={(e) => setMba(e.target.value)}
          onFocus={() => void unlinkedCampaigns(f.code).then(setOptions)}
          list={listId}
          className="h-9 w-32"
        />
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o.mba} value={o.mba}>
              {o.name}
            </option>
          ))}
        </datalist>
      </TableCell>
      <TableCell className="flex gap-2">
        <Button size="sm" variant="outline" disabled={!mba.trim()} onClick={() => onLink({ ...base, recordType: "campaign", recordKey: mba }, linked(mba.trim()))}>
          Link
        </Button>
        {clientFeatureOn("campaign_shell_create") ? <CreateCampaignFromChannel f={f} onDone={onDone} /> : null}
        <Button size="sm" variant="ghost" onClick={() => onLink({ ...base, recordType: "not_a_campaign" }, onDone)}>
          Not a campaign
        </Button>
      </TableCell>
    </>
  )
}

const TYPE_LABEL: Record<LinkRow["recordType"], string> = {
  client: "Client",
  campaign: "Campaign",
  not_a_campaign: "Not a campaign",
  not_a_client: "Not a client",
}

function ActiveLinks({ links, onUnlink }: { links: LinkRow[]; onUnlink: (id: number) => void }) {
  if (!links.length) {
    return <p className="text-sm text-muted-foreground">No links yet. Run a scan.</p>
  }
  return (
    <div className="space-y-2">
      <h3 className="text-base font-medium text-foreground">Linked ({links.length})</h3>
      <div className="overflow-x-auto rounded-card border border-border bg-card shadow-e1">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>AV record</TableHead>
              <TableHead>Microsoft 365</TableHead>
              <TableHead>Linked by</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {links.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  {TYPE_LABEL[l.recordType]}
                  {l.status && l.status !== "ready" ? (
                    <Badge variant="attention" size="sm" className="ml-2" title={l.lastError ?? undefined}>
                      {l.status === "failed" ? "Set-up failed" : "Being set up"}
                    </Badge>
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-sm">{l.recordType === "not_a_client" ? "—" : l.recordType === "not_a_campaign" ? l.clientCode : l.recordKey}</TableCell>
                <TableCell>
                  {l.recordType === "not_a_client" ? (
                    l.name
                  ) : (
                    <a href={l.webUrl} target="_blank" rel="noreferrer" className="text-primary underline-offset-4 hover:underline">
                      {l.name}
                    </a>
                  )}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{l.linkedBy === "person" ? "A person" : l.linkedBy === "created" ? "Made by AV" : "Scan"}</TableCell>
                <TableCell className="space-y-1">
                  <Button size="sm" variant="ghost" onClick={() => onUnlink(l.id)}>
                    Unlink
                  </Button>
                  {l.recordType === "campaign" && (l.status ?? "ready") === "ready" ? <CampaignFolderCheck mba={l.recordKey} auto={false} /> : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
