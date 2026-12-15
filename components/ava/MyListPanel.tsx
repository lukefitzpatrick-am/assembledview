"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"

import { Section } from "@/components/layout/Section"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { StatusPill } from "@/components/ui/status-pill"
import type { MyListItem, MyListSource } from "@/lib/ava/inbox/myList"
import type { MyList } from "@/lib/ava/inbox/myListRead"
import { formatHomeStartDay } from "@/lib/dashboard/homeBrief"

const SOURCE: Record<MyListSource, string> = {
  task: "Task",
  start: "Line starts",
  meeting: "From a meeting",
  mail: "Email",
  teams: "Teams",
  calendar: "Calendar",
}
const NEEDS: Record<string, string> = { mail_drafts: "Outlook mail", teams: "Teams chats", calendar: "your calendar" }

/** Microsoft sign-in that adds a reading permission (browser navigation, never fetched). */
export const connectHref = (feature: string) => `/api/codex/m365/connect?feature=${encodeURIComponent(feature)}`

type Scan = { added: number; needs: string[]; failed: string[]; skipped?: boolean }

/** The person's My list, its refresh, and the once-a-day refresh on first visit (Q103). Shared with the home screen lanes. */
export function useMyList() {
  const [list, setList] = useState<MyList | "loading" | "error" | "hidden">("loading")
  const [scan, setScan] = useState<Scan | null>(null)
  const [busy, setBusy] = useState(false)
  const autoRan = useRef(false)

  const load = useCallback(async () => {
    try {
      // After 20s with no answer the list says it could not be loaded, so the home screen never waits on it for ever.
      const res = await fetch("/api/ava/my-list", { cache: "no-store", signal: AbortSignal.timeout(20_000) })
      // 404: the switch is off or the person isn't in the Q105 pilot yet; show nothing.
      setList(res.ok ? ((await res.json()) as MyList) : res.status === 404 ? "hidden" : "error")
    } catch {
      setList("error")
    }
  }, [])

  const refresh = useCallback(async () => {
    setBusy(true)
    try {
      const res = await fetch("/api/ava/my-list/refresh", { method: "POST" })
      setScan(res.ok ? ((await res.json()) as Scan) : { added: 0, needs: [], failed: ["reading"] })
    } catch {
      setScan({ added: 0, needs: [], failed: ["reading"] })
    } finally {
      setBusy(false)
      await load()
    }
  }, [load])

  useEffect(() => {
    void load()
  }, [load])

  // Q103: the first visit of the day refreshes once, for a person who has started reading before.
  useEffect(() => {
    if (autoRan.current || typeof list !== "object" || !list.lastScan || !list.stale) return
    autoRan.current = true
    void refresh()
  }, [list, refresh])

  return { list, scan, busy, load, refresh }
}

/** Q88/Q107 "My list" (switch ava_inbox_scan): the person's tasks, line starts and suggestions in three buckets. */
/** `startClosed` (Classic home): the list sits behind a "Show my list" toggle, closed until opened. */
export function MyListPanel({ className, startClosed = false }: { className?: string; startClosed?: boolean }) {
  const { list, scan, busy, load, refresh } = useMyList()

  if (list === "hidden") return null
  return (
    <div className={className ?? "rounded-card bg-card p-5"}>
      <Section
        title="My list"
        actions={
          typeof list === "object" ? (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void refresh()}>
              {busy ? "Reading…" : list.lastScan ? "Refresh" : "Read my mail and Teams"}
            </Button>
          ) : null
        }
      >
        {list === "loading" ? (
          <p className="text-sm text-muted-foreground">Loading your list.</p>
        ) : list === "error" ? (
          <p className="text-sm text-muted-foreground">My list could not be loaded.</p>
        ) : (
          <Fold closed={startClosed} count={list.buckets.today.length + list.buckets.thisWeek.length + list.buckets.later.length}>
          <div className="flex flex-col gap-5">
            <Status list={list} scan={scan} />
            <Bucket title="Today" items={list.buckets.today} clients={list.clients} onChanged={load} empty="Nothing for today." />
            <Bucket title="This week" items={list.buckets.thisWeek} clients={list.clients} onChanged={load} empty="Nothing else this week." />
            <Bucket title="Later" items={list.buckets.later} clients={list.clients} onChanged={load} empty="Nothing later yet." />
            {list.closed.length > 0 ? (
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">Handled in the last 7 days ({list.closed.length})</summary>
                <ul className="mt-2 flex flex-col gap-1">
                  {list.closed.map((item) => (
                    <li key={item.key} className="truncate text-sm text-muted-foreground">
                      {SOURCE[item.source]}: {item.title}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
          </Fold>
        )}
      </Section>
    </div>
  )
}

function Fold({ closed, count, children }: { closed: boolean; count: number; children: React.ReactNode }) {
  if (!closed) return children
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2 text-sm text-foreground">Show my list ({count})</summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}

export function Status({ list, scan }: { list: MyList; scan: Scan | null }) {
  const lines: string[] = []
  if (!list.lastScan) lines.push("Ava hasn't read your mail, Teams or calendar yet. Press Read my mail and Teams to start.")
  else lines.push(`Last read ${new Date(list.lastScan.scannedAt).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}.`)
  if (scan && !scan.skipped && scan.added > 0) lines.push(`${scan.added} new suggestion${scan.added === 1 ? "" : "s"}.`)
  if (scan?.failed.length) lines.push(`Couldn't read: ${scan.failed.join(", ")}. Try Refresh later.`)
  if (list.missing.length) lines.push(`Not shown just now: ${list.missing.join(", ")}.`)
  return (
    <div className="flex flex-col gap-1">
      {lines.map((l) => (
        <p key={l} className="text-[13px] text-muted-foreground">{l}</p>
      ))}
      {scan?.needs.length ? (
        <p className="text-[13px] text-foreground">
          Allow Ava to read{" "}
          {scan.needs.map((f, i) => (
            <span key={f}>
              {i > 0 ? ", " : ""}
              <a className="font-semibold underline-offset-4 hover:underline" href={connectHref(f)}>
                {NEEDS[f] ?? f}
              </a>
            </span>
          ))}
          .
        </p>
      ) : null}
    </div>
  )
}

function Bucket(props: { title: string; items: MyListItem[]; clients: MyList["clients"]; onChanged: () => Promise<void>; empty: string }) {
  // Line starts can run to dozens a week, so they sit in their own group, closed until opened.
  const starts = props.items.filter((item) => item.source === "start")
  const others = props.items.filter((item) => item.source !== "start")
  const rows = (items: MyListItem[]) => (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <Row key={item.key} item={item} clients={props.clients} onChanged={props.onChanged} />
      ))}
    </ul>
  )
  return (
    <div className="flex flex-col gap-2">
      <p className="font-semibold text-foreground">{props.title}</p>
      {props.items.length === 0 ? <p className="text-sm text-muted-foreground">{props.empty}</p> : null}
      {others.length > 0 ? rows(others) : null}
      {starts.length > 0 ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm text-foreground">
            {SOURCE.start} ({starts.length})
          </summary>
          <div className="mt-2">{rows(starts)}</div>
        </details>
      ) : null}
    </div>
  )
}

export function Row({ item, clients, onChanged }: { item: MyListItem; clients: MyList["clients"]; onChanged: () => Promise<void> }) {
  const [clientId, setClientId] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const needsClient = item.suggestionId != null && !item.client

  const decide = async (action: "accept" | "dismiss") => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/ava/my-list/suggestions/${item.suggestionId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, clientId: clientId ? Number(clientId) : undefined }),
      })
      if (!res.ok) setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't work.")
      else await onChanged()
    } finally {
      setBusy(false)
    }
  }

  const title = item.href ? (
    item.href.startsWith("/") ? (
      <Link href={item.href} className="min-w-0 text-sm text-foreground hover:underline">{item.title}</Link>
    ) : (
      <a href={item.href} target="_blank" rel="noopener noreferrer" className="min-w-0 text-sm text-foreground hover:underline">{item.title}</a>
    )
  ) : (
    <span className="min-w-0 text-sm text-foreground">{item.title}</span>
  )

  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-[13px] text-muted-foreground">{SOURCE[item.source]}</span>
          {title}
        </div>
        {item.overdue ? (
          <StatusPill tone="critical" label="Overdue" size="sm" />
        ) : item.date ? (
          <span className="num shrink-0 text-[13px] text-muted-foreground">{formatHomeStartDay(item.date)}</span>
        ) : null}
      </div>
      {item.note || item.client ? (
        <p className="truncate text-[13px] text-muted-foreground">{[item.client, item.note].filter(Boolean).join(" · ")}</p>
      ) : null}
      {item.suggestionId != null ? (
        <div className="flex flex-wrap items-center gap-2">
          {needsClient ? (
            <Combobox
              options={clients.map((c) => ({ value: String(c.id), label: c.name }))}
              value={clientId}
              onValueChange={setClientId}
              placeholder="Client for the task"
              searchPlaceholder="Find a client"
              buttonClassName="h-8 w-56"
            />
          ) : null}
          <Button type="button" size="sm" disabled={busy || (needsClient && !clientId)} onClick={() => void decide("accept")}>
            Make a task
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void decide("dismiss")}>
            Dismiss
          </Button>
          {error ? <span className="text-[13px] text-destructive">{error}</span> : null}
        </div>
      ) : null}
    </li>
  )
}
