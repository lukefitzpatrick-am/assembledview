/**
 * C-200 (decision 3 B, S32 A, B51): tasks are written only in Tasks. The lint
 * module boundary that eslint.config.mjs applies: outside the zone, nothing
 * imports lib/codex (but its read modules), the /tasks UI or a Codex route
 * handler, and no string holds a /api/codex URL (read through `codexGet`).
 * Named server writers and the switch allowlist are the only exceptions, each
 * by export (B51fix). Self-test: scripts/__tests__/eslint-codex-boundary.test.mjs.
 */
import path from "node:path"

/** May write tasks: the Tasks pages, their components, the Codex API and lib/codex. */
const CODEX_ZONE = ["app/tasks", "components/tasks", "app/api/codex", "lib/codex"]
const TESTS = ["**/__tests__/**", "**/*.test.*", "**/*.spec.*"]
/** The app source the boundary covers (scripts and tests are not app code). */
export const CODEX_SOURCE = ["{app,components,lib,src,hooks,contexts}/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}", "middleware.ts"]

/**
 * The lib/codex modules code outside the zone may import. They hold no writes:
 * each may import only other read modules and non-Codex code, and holds no
 * SQL write, no db insert, update or delete and no non-GET fetch
 * (`CODEX_WRITE_SELECTORS`). Every other lib/codex module is a write module by
 * place: a new one stays inside the zone until it is listed here.
 */
export const CODEX_READ_MODULES = [
  "avaSpend.ts",
  "clientCodexContext.ts",
  "clientExists.ts",
  "clientMbas.ts",
  "composeLink.ts",
  "dueDate.ts",
  "estimateParse.ts",
  "estimatedMinutesColumn.ts",
  "helpRoster.ts",
  "myOpenTasks.ts",
  "notificationsEmail.ts",
  "projects.ts",
  "queryHelpers.ts",
  "quickAddParse.ts",
  "readFetch.ts",
  "recurringRule.ts",
  "rosterRead.ts",
  "rosterResolve.ts",
  "seedProfile.ts",
  "shadowRoles.ts",
  "systemActors.ts",
  "taskVisibility.ts",
  "types.ts",
  "workView.ts",
].map((f) => `lib/codex/${f}`)

/** Read modules that take types (never values) from a write module. */
const CODEX_READ_TYPE_IMPORTS = {
  "lib/codex/notificationsEmail.ts": ["lib/codex/notifications.ts"],
  "lib/codex/taskVisibility.ts": ["lib/codex/repo.ts"],
}

/**
 * The named server writers outside the zone (system writers, not UI). `may`:
 * each zone module it may import, with the exports it may take. `callers`:
 * the only files that may import it, the zone included, with the exports each
 * may take ("any": every file, every export).
 */
export const CODEX_SERVER_WRITERS = [
  {
    file: "lib/pacing/relabel/handlers.ts",
    may: { "lib/codex/repo.ts": ["createTask"] },
    callers: {
      "app/api/pacing/relabels/route.ts": ["runRelabelList"],
      "app/api/pacing/relabels/[id]/route.ts": ["runRelabelGet"],
      "app/api/pacing/relabels/preview/route.ts": ["runRelabelPreview"],
      "app/api/pacing/relabels/apply/route.ts": ["runRelabelApply"],
      "app/api/pacing/relabels/[id]/revert/route.ts": ["runRelabelRevert"],
    },
    why: "relabel apply, revert and block make a task for the person who acted",
  },
  {
    file: "lib/pacing/relabel/autoClose.ts",
    may: { "lib/codex/repo.ts": ["updateTaskFollowingSections"] },
    callers: { "app/api/cron/pacing-digest/route.ts": ["runCloseUntouchedRelabelTasks"] },
    why: "the relabel auto-close completes the request task as system:relabel (C-264)",
  },
  {
    file: "lib/fireflies/proposalRepo.ts",
    may: { "lib/codex/repo.ts": ["createTask", "softDeleteTask"] },
    callers: {
      "lib/fireflies/runSync.ts": ["insertProposalsFromNote"],
      "app/api/codex/proposals/route.ts": ["batchAcceptForNote", "listProposedInbox"],
      "app/api/codex/proposals/expire-stale/route.ts": ["expireStaleProposals"],
      "app/api/codex/proposals/dismiss-all/route.ts": ["dismissAllProposedForNote"],
      "app/api/codex/proposals/[id]/accept/route.ts": ["acceptProposal", "AcceptEdits"],
      "app/api/codex/proposals/[id]/dismiss/route.ts": ["dismissProposal"],
      "app/api/codex/tasks/[id]/dismiss-auto/route.ts": ["dismissAutoCreatedTask"],
      "app/api/cron/codex-recurring/route.ts": ["expireStaleProposals"],
    },
    why: "meeting action items: the Inbox accept and the Fireflies sync",
  },
  {
    file: "lib/ava/actions/codexTask.ts",
    may: {
      "lib/codex/repo.ts": ["createTask"],
      "lib/codex/assigneeWrite.ts": ["resolveAssigneeForWrite"],
    },
    callers: {
      "lib/ava/actions/confirm.ts": ["createTaskFromAvaProposal", "CodexTaskResult"],
      // Q88: Make a task on a My list suggestion; the person's press is the confirm.
      "app/api/ava/my-list/suggestions/[id]/route.ts": ["createTaskFromAvaProposal"],
    },
    why: "a task AVA proposed, created only after the person confirms it (Luke, 30 Nov: R4 and the C-200 exception)",
  },
  {
    file: "lib/campaignSetup/seedShellTasks.ts",
    may: { "lib/codex/seedTasks.ts": ["seedTasksForCampaign"] },
    callers: { "lib/campaignSetup/store.server.ts": ["seedShellTasks"] },
    why: "Create campaign makes the campaign tasks from the Campaign profile when the person ticks it (Luke, 10 Dec: Q302)",
  },
  {
    file: "lib/newBusiness/codex.server.ts",
    may: { "lib/codex/projectsRepo.ts": ["createProject", "createTasksInSection"] },
    callers: {
      "app/api/new-business/opportunities/route.ts": ["startPitchProject"],
      "app/api/new-business/opportunities/[id]/teams/route.ts": ["startPitchProject"],
      "app/new-business/opportunities/[id]/page.tsx": ["codexPitchOn"],
    },
    why: "a new opportunity gets its Codex pitch project with five starter tasks (Luke, 14 Dec: Q365)",
  },
  {
    file: "lib/ava/actions/mailDraft.ts",
    may: { "lib/codex/m365Token.ts": ["getGraphAccessToken"] },
    callers: { "lib/ava/actions/confirm.ts": ["saveOutlookDraft", "MailDraftResult"] },
    why: "an Outlook draft AVA proposed, saved in the person's own mailbox with Mail.ReadWrite only after they confirm it; never sends (Luke, 30 Nov: R8 and the named exception)",
  },
  {
    file: "lib/ava/inbox/scan.ts",
    may: { "lib/codex/m365Token.ts": ["getGraphAccessToken"] },
    callers: "any",
    why: "My list reads the person's own mail, Teams and calendar with their own sign-in, on their visit only, read only (Luke, 8 Dec: Q88, Q103-108)",
  },
  {
    file: "app/api/cron/codex-recurring/route.ts",
    may: { "lib/codex/runRecurring.ts": ["runCodexRecurring"] },
    callers: {},
    why: "the recurring task cron, system:recurring",
  },
  {
    file: "lib/auth0.ts",
    may: { "lib/codex/auth0LoginUpsert.ts": ["syncAdminRosterOnLogin"] },
    callers: "any",
    why: "an admin's login adds or refreshes their roster row, fail soft, inside the login hook; a new row goes through the roster rules (S18, B53)",
  },
  {
    file: "app/api/cron/auth0-roster-sync/route.ts",
    may: { "lib/codex/auth0RosterSync.ts": ["runAuth0RosterSync"] },
    callers: {},
    why: "the nightly Auth0 admin roster sync; a new row goes through the roster rules (S18, B53)",
  },
  {
    file: "app/api/admin/auth0-roster-sync/route.ts",
    may: { "lib/codex/auth0RosterSync.ts": ["runAuth0RosterSync"] },
    callers: {},
    why: "an admin runs the same roster sync by hand; a new row goes through the roster rules (S18, B53)",
  },
  {
    file: "app/api/cron/codex-notifications/route.ts",
    may: { "lib/codex/notificationsRepo.ts": ["runDailyNotifications"], "lib/codex/mondayBrief.ts": ["runMondayBriefs"] },
    callers: {},
    why: "the daily cron writes due reminders and marks digests sent; on Mondays, the client briefs first (phase 4)",
  },
  {
    file: "app/api/plans/save/route.ts",
    may: { "lib/codex/campaignNotify.ts": ["notifyCampaignChange"] },
    callers: {},
    why: "a plan save tells the campaign's followers in the bell and the digest (0139, Q135); never fails the save",
  },
  {
    file: "app/api/cron/work-status/route.ts",
    may: { "lib/codex/workLiveNotify.ts": ["notifyWorkLive"] },
    callers: {},
    why: "a fix or feature that goes Live tells whoever raised it in the bell, never by email (0172, Q607); never fails the save",
  },
]

/**
 * The switch allowlist: the pages that wrote tasks before
 * `codex_contained_writes` keep their old code for switch off. Allowed only
 * while the switch is in lib/features/registry.ts (the self-test fails once it
 * is gone: delete the old paths and this list). `may`: zone files it imports,
 * by export. `urls`: its /api/codex lines, each under its own
 * `eslint-disable-next-line` naming C-200 (a new one fails the self-test).
 */
export const CODEX_SWITCH_ALLOWLIST = [
  { file: "components/pacing/detail/CampaignAskHelpDialog.tsx", may: {}, urls: 3 },
  { file: "components/pacing/scenario/ScenarioPlannerContext.tsx", may: {}, urls: 2 },
  { file: "components/pacing/scenario/ScenarioPlannerDrawer.tsx", may: {}, urls: 2 },
  { file: "components/creative/CreativeAdminLanding.tsx", may: { "components/tasks/TaskFormDialog.tsx": ["TaskFormDialog"] }, urls: 1 },
]

/** Files outside the zone that name /api/codex without calling it. */
export const CODEX_URL_PROSE = [
  "lib/api/tenantRouteInventory.ts", // the tenant route inventory matches the prefix
  "lib/features/registry.ts", // switch descriptions
  "components/ava/MyListPanel.tsx", // a Connect link (browser navigation to Microsoft sign-in), never fetched
]

const MESSAGE =
  "C-200: tasks are written only in Tasks. Read through a lib/codex read module or codexGet (lib/codex/readFetch), or link into /tasks (lib/codex/composeLink)."

/** `no-restricted-syntax` entries for a /api/codex URL in a string or template, rooted or relative (`api/codex/...`). */
const URL_RE = "(^|\\/)api\\/codex(?![\\w-])"
export const CODEX_URL_SELECTORS = [
  { selector: `Literal[value=/${URL_RE}/]`, message: MESSAGE },
  { selector: `TemplateElement[value.cooked=/${URL_RE}/]`, message: MESSAGE },
]

/** `no-restricted-syntax` entries: `import()` and `require()` take a plain string, so the import boundary can read where they point (a template with no `${}` passed it). */
const SPECIFIER_MESSAGE = "C-200: write the import() or require() specifier as a plain string, not a template."
export const CODEX_SPECIFIER_SELECTORS = [
  { selector: "ImportExpression > TemplateLiteral.source[expressions.length=0]", message: SPECIFIER_MESSAGE },
  { selector: "CallExpression[callee.name='require'] > TemplateLiteral.arguments[expressions.length=0]", message: SPECIFIER_MESSAGE },
]

const WRITE_MESSAGE = "C-200: a lib/codex read module holds no write. Put the write in a write module (it stays inside the Tasks zone)."
/** `no-restricted-syntax` entries for a write in a read module. `FOR UPDATE` row locks and `URLSearchParams.delete` pass. */
const UPDATE_SQL = "(?<!\\bFOR\\s+(NO\\s+KEY\\s+)?)\\bUPDATE(\\s+ONLY)?(\\s+[\\w.\"]+(\\s+(AS\\s+)?\\w+)?\\s+SET\\b|\\s*$)"
const CODEX_WRITE_SELECTORS = [
  ...["Literal[value", "TemplateElement[value.raw"].flatMap((at) => [
    { selector: `${at}=/\\b(INSERT\\s+INTO|DELETE\\s+FROM|MERGE\\s+INTO)\\b/i]`, message: WRITE_MESSAGE },
    { selector: `${at}=/${UPDATE_SQL}/]`, message: WRITE_MESSAGE },
  ]),
  { selector: "CallExpression[callee.property.name=/^(insert|update|delete)$/][callee.object.name=/^(db|tx|trx|database|executor)$/]", message: WRITE_MESSAGE },
  { selector: "MemberExpression[property.name=/^(values|set|where)$/] > CallExpression.object[callee.property.name=/^(insert|update|delete)$/]", message: WRITE_MESSAGE },
  { selector: "Literal[value=/\\bTRUNCATE\\s+(TABLE\\s+)?[\\w.\"]+/], TemplateElement[value.raw=/\\bTRUNCATE\\s+(TABLE\\s+)?[\\w.\"]+/]", message: WRITE_MESSAGE },
  {
    selector: "CallExpression:matches([callee.name='fetch'], [callee.object.name=/^(window|globalThis|self)$/][callee.property.name='fetch']) > ObjectExpression > Property[key.name='method'][value.value!=/^GET$/i]",
    message: WRITE_MESSAGE,
  },
]

/** True for a repo path inside the Tasks zone. */
const inCodexZone = (file) => CODEX_ZONE.some((d) => file.startsWith(`${d}/`))
const globEscape = (file) => file.replace(/[[\]()*?{}!+@]/g, "\\$&")
const zoneGlobs = CODEX_ZONE.map((d) => `${d}/**`)

/** Where the URL selectors do not apply. */
export const CODEX_URL_IGNORES = [
  ...zoneGlobs,
  ...TESTS,
  ...CODEX_URL_PROSE,
]

/**
 * Every import allowance by file: `module` the file may import, `names` the
 * exports it may take (null: types only). A named writer's own modules, an
 * allowlisted page's, a caller's writer, a read module's type imports.
 */
export function codexAllowances() {
  const own = (e) => Object.entries(e.may).map(([module, names]) => ({ file: e.file, module, names }))
  return [
    ...CODEX_SERVER_WRITERS.flatMap((w) => [
      ...own(w),
      ...(w.callers === "any" ? [] : Object.entries(w.callers).map(([file, names]) => ({ file, module: w.file, names }))),
    ]),
    ...CODEX_SWITCH_ALLOWLIST.flatMap(own),
    ...Object.entries(CODEX_READ_TYPE_IMPORTS).flatMap(([file, mods]) => mods.map((module) => ({ file, module, names: null }))),
  ]
}

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
/**
 * A regex (source) for the specifiers that name `module` from `file`, any
 * extension: the `@/` alias, the relative path, or any other spelling that
 * ends at its folder and name (`../../../lib/codex/repo`, `@/lib/codex/./repo`).
 * Only governed files get these patterns, so a wider match only holds a file to its list.
 */
export function codexSpecifier(file, module) {
  const bare = module.replace(/\.[cm]?[jt]sx?$/, "")
  const rel = path.posix.relative(path.posix.dirname(file), bare)
  const end = `${reEscape(path.posix.basename(path.posix.dirname(bare)))}\\/(.*\\/)?${reEscape(path.posix.basename(bare))}`
  return `^(${reEscape(`@/${bare}`)}|${reEscape(rel.startsWith(".") ? rel : `./${rel}`)}|(.*\\/)?${end})(\\.[cm]?[jt]sx?)?$`
}

/** `no-restricted-syntax` entries: `import()` and `require()` of an allowance take only its exports, destructured. */
function dynamicSelectors({ file, module, names }) {
  const re = codexSpecifier(file, module)
  const message = `C-200: from ${module} this file may import only ${names?.length ? names.join(", ") : "types"}, statically or as \`const { name } = await import(...)\`.`
  const destructured = `VariableDeclarator[init.argument.source.value=/${re}/] > ObjectPattern`
  return [
    `ImportExpression[source.value=/${re}/]:not(VariableDeclarator[id.type="ObjectPattern"] > AwaitExpression > ImportExpression)`,
    `${destructured} > Property[key.name!=/^(${(names ?? []).map(reEscape).join("|")})$/]`,
    `${destructured} > RestElement`,
    `CallExpression[callee.name="require"][arguments.0.value=/${re}/]`,
  ].map((selector) => ({ selector, message }))
}

/**
 * The `import/no-restricted-paths` zones for a file outside the zone (or a
 * read module) when `outside`, else for a zone file. `file` null: no allowance.
 */
function codexZones(file, outside) {
  const may = codexAllowances().filter((a) => a.file === file).map((a) => a.module)
  const zones = []
  if (outside) {
    for (const from of CODEX_ZONE) {
      const except = [...(from === "lib/codex" ? CODEX_READ_MODULES : []), ...may]
        .filter((m) => m.startsWith(`${from}/`))
        .map((m) => m.slice(from.length + 1))
      zones.push({ target: ".", from, except, message: MESSAGE })
    }
  }
  for (const w of CODEX_SERVER_WRITERS) {
    if (w.callers === "any" || w.file === file || file in w.callers) continue
    zones.push({ target: ".", from: w.file, message: `C-200 exception (${w.why}): only its named callers may import it.` })
  }
  return zones
}

/**
 * Flat config blocks for the import boundary: outside the zone, inside it,
 * then one block per governed file (named writers, their callers, allowlisted
 * pages, read modules). A later block replaces a rule's options, so each
 * per-file block repeats what the file gets from the rest of the config:
 * `restrictedImportsFor(file)` (the file's `no-restricted-imports` patterns from the rest of the config)
 * and `syntaxFor(file)` (its other `no-restricted-syntax` selectors).
 */
export function codexImportBlocks(root, { restrictedImportsFor, syntaxFor }) {
  const paths = (zones) => ({
    "import/no-restricted-paths": zones.length ? ["error", { basePath: root, zones }] : "off",
  })
  const allowances = codexAllowances()
  const governed = [...new Set([...allowances.map((a) => a.file), ...CODEX_SERVER_WRITERS.map((w) => w.file), ...CODEX_READ_MODULES])]
  return [
    { files: CODEX_SOURCE, ignores: [...zoneGlobs, ...TESTS], rules: paths(codexZones(null, true)) },
    { files: zoneGlobs, ignores: TESTS, rules: paths(codexZones(null, false)) },
    ...governed.map((file) => {
      const read = CODEX_READ_MODULES.includes(file)
      const own = allowances.filter((a) => a.file === file)
      const syntax = [...syntaxFor(file), ...CODEX_SPECIFIER_SELECTORS, ...(read ? CODEX_WRITE_SELECTORS : []), ...own.flatMap(dynamicSelectors)]
      const imports = own.map((a) => ({
        regex: codexSpecifier(file, a.module),
        caseSensitive: true,
        ...(a.names ? { allowImportNames: a.names } : { allowTypeImports: true }),
        message: `C-200: ${file} may import only ${a.names ? a.names.join(", ") : "types"} from ${a.module}.`,
      }))
      return {
        files: [globEscape(file)],
        rules: {
          ...paths(codexZones(file, read || !inCodexZone(file))),
          "no-restricted-imports": ["error", { patterns: [...restrictedImportsFor(file), ...imports] }],
          "no-restricted-syntax": syntax.length ? ["error", ...syntax] : "off",
        },
      }
    }),
    // The allowlisted pages: a C-200 disable comment that no longer silences a URL fails lint.
    { files: CODEX_SWITCH_ALLOWLIST.map((a) => globEscape(a.file)), linterOptions: { reportUnusedDisableDirectives: "error" } },
  ]
}

/** The URL selectors for a file (named files are never tests). */
export const codexUrlSelectorsFor = (file) =>
  inCodexZone(file) || CODEX_URL_PROSE.includes(file) ? [] : CODEX_URL_SELECTORS
