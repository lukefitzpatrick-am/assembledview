/**
 * UX1 item 8: the client hub's Identity section. Pure: the reads in, one row
 * per system out (linked, missing or not ready), missing first. Read only;
 * each row links to the screen that fixes it. Browser safe (no db imports).
 */

export type IdentityState = "linked" | "missing" | "not_ready"

export type ClientIdentityRow = {
  system: string
  state: IdentityState
  /** What is linked, one entry per external name or id. */
  items: string[]
  /** Plain words for a missing or not ready row. */
  note: string | null
  fixLabel: string
  fixHref: string
}

/** A source read: its rows, or null when its table is not there yet. */
export type IdentityRead<T> = T[] | null

export type ClientIdentityReads = {
  slug: string
  record: {
    name: string | null
    mbaIdentifier: string | null
    aliases: string[]
    sharepointSiteUrl: string | null
    teamsGroupId: string | null
    /** The older per-platform id columns on clients (idmeta, idgoogleads ...), label → value. */
    oldPlatformIds: Array<{ label: string; value: string }>
  }
  xeroContacts: IdentityRead<{ name: string | null; contactId: string }>
  platformAccounts: IdentityRead<{ platform: string; accountRef: string; label: string | null }>
  webReport: IdentityRead<{ ga4: string | null; gsc: string | null; status: string | null }>
  myHours: IdentityRead<{ kind: string; name: string | null; id: string }>
  financeOwner: IdentityRead<{ name: string | null; email: string | null }>
}

const NOT_READY = "Its table is not set up in this database yet."

function row(
  system: string,
  read: IdentityRead<string> | string[],
  missingNote: string,
  fixLabel: string,
  fixHref: string,
): ClientIdentityRow {
  if (read === null) return { system, state: "not_ready", items: [], note: NOT_READY, fixLabel, fixHref }
  const items = read.filter((s) => s.trim() !== "")
  return items.length > 0
    ? { system, state: "linked", items, note: null, fixLabel, fixHref }
    : { system, state: "missing", items: [], note: missingNote, fixLabel, fixHref }
}

const map = <T,>(read: IdentityRead<T>, fn: (r: T) => string): IdentityRead<string> => (read === null ? null : read.map(fn))

const ORDER: Record<IdentityState, number> = { missing: 0, not_ready: 1, linked: 2 }

export function buildIdentityRows(reads: ClientIdentityReads): ClientIdentityRow[] {
  const hub = `/client/${encodeURIComponent(reads.slug)}`
  const r = reads.record
  const platformItems: IdentityRead<string> =
    reads.platformAccounts === null && r.oldPlatformIds.length === 0
      ? null
      : [
          ...(reads.platformAccounts ?? []).map((a) => `${a.platform}: ${a.label ? `${a.label} (${a.accountRef})` : a.accountRef}`),
          ...r.oldPlatformIds.map((o) => `${o.label}: ${o.value} (old field)`),
          ...(reads.platformAccounts === null ? ["Platform accounts table not set up yet, so only old fields show"] : []),
        ]
  const rows = [
    row(
      "App record",
      [
        r.name ? `Name: ${r.name}` : "",
        r.mbaIdentifier ? `MBA prefix: ${r.mbaIdentifier}` : "",
        ...r.aliases.map((a) => `Also known as: ${a}`),
      ],
      "No name or MBA prefix.",
      "Edit in Client details on this page",
      hub,
    ),
    row(
      "Xero",
      map(reads.xeroContacts, (c) => c.name ?? c.contactId),
      "No Xero contact linked, so this client's Xero invoices can't be matched to it.",
      "Link in Finance > Bill > Exceptions",
      "/finance/xero",
    ),
    row(
      "Ad platforms",
      platformItems,
      "No ad platform account, so delivery can't be tied to this client.",
      "Add platform accounts",
      `${hub}#platform-accounts`,
    ),
    row(
      "Web report",
      map(reads.webReport, (w) =>
        // A report with neither property is not a link, whatever its status.
        w.ga4 || w.gsc
          ? [w.ga4 ? `GA4 ${w.ga4}` : "", w.gsc ? `Search Console ${w.gsc}` : "", w.status ? `status ${w.status}` : ""]
              .filter(Boolean)
              .join(", ")
          : "",
      ),
      "No GA4 property or Search Console site set up.",
      "Set up the web report",
      `/admin/web-reports/${encodeURIComponent(reads.slug)}`,
    ),
    row(
      "MyHours",
      map(reads.myHours, (m) => `${m.kind}: ${m.name ?? m.id}`),
      "No MyHours client or project linked, so time can't be counted against this client.",
      "Map in MyHours mapping",
      "/admin/myhours-mapping",
    ),
    row(
      "Fireflies",
      [r.name ?? "", ...r.aliases],
      "No name for meeting titles to match.",
      "Review unattributed meetings",
      "/admin/fireflies-unattributed",
    ),
    row(
      "Microsoft 365",
      [r.sharepointSiteUrl ? `SharePoint ${r.sharepointSiteUrl}` : "", r.teamsGroupId ? `Teams group ${r.teamsGroupId}` : ""],
      "No SharePoint site or Teams group.",
      "Check M365 reconciliation",
      "/admin/m365-reconciliation",
    ),
    row(
      "Finance owner",
      map(reads.financeOwner, (o) => o.name ?? o.email ?? ""),
      "No finance owner, so the weekly Xero check goes to the ops list only.",
      "Set in Finance > Month-end > Billing profiles",
      "/finance/owners",
    ),
  ]
  return rows.map((x, i) => ({ x, i })).toSorted((a, b) => ORDER[a.x.state] - ORDER[b.x.state] || a.i - b.i).map(({ x }) => x)
}
