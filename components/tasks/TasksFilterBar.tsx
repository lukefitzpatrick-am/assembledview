"use client"

import { rosterDisplayName } from "@/lib/codex/rosterResolve"
import { ChevronDown, Columns3, LayoutList, X } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { MultiSelectCombobox } from "@/components/ui/multi-select-combobox"
import { isOpenStatusSet, OPEN_STATUSES } from "@/lib/codex/focusTiles"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { TaskMbaSelect } from "@/components/tasks/TaskMbaSelect"
import type { MbaPlanRow } from "@/lib/codex/clientMbas"
import { myWeekDueBefore } from "@/lib/codex/quickAddParse"
import {
  TASK_SORT_OPTIONS,
  parseTaskSort,
  type TaskSortKey,
} from "@/lib/codex/queryHelpers"
import {
  STATUSES,
  TASK_CATEGORY_OPTIONS,
  categoryLabel,
  statusMeta,
  taskPriorityChoices,
  taskPriorityLabel,
} from "@/lib/codex/types"
import { cn } from "@/lib/utils"
import { BUSINESS_TZ } from "@/lib/dates/melbourne"

const ALL = "__all__"
const UNASSIGNED = "__unassigned__"
const INACTIVE_HEADING = "__inactive__"

const SOURCE_OPTIONS = [
  { value: "manual", label: "Manual" },
  { value: "ava", label: "From a meeting" },
  { value: "template", label: "Template" },
  { value: "recurring", label: "Recurring" },
  { value: "profile", label: "Profile" },
] as const

function myWeekChipLabel(now = new Date()): string {
  const ymd = myWeekDueBefore(now)
  const [y, m, d] = ymd.split("-").map(Number)
  const due = new Intl.DateTimeFormat("en-AU", {
    timeZone: BUSINESS_TZ,
    day: "numeric",
    month: "short",
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)))
  return `My week · due by ${due}, incl. overdue`
}

function sourceLabel(value: string): string {
  return SOURCE_OPTIONS.find((option) => option.value === value)?.label ?? value
}

function priorityLabel(value: string): string {
  return taskPriorityLabel(value)
}

type ClientOpt = { id: number; label: string }
type MemberOpt = { email: string; name: string; active?: boolean }

export type TasksFilterBarProps = {
  search: string
  clientId: string
  mbaFilter: string
  mbaPlans: MbaPlanRow[]
  assigneeEmail: string
  categoryFilter: string
  statusFilter: string[]
  priorities: string[]
  /** B40fix: offer ASAP (codex_projects on and 0118 applied). An ASAP filter already set still shows. */
  showAsap?: boolean
  overdue: boolean
  unassigned: boolean
  noClient: boolean
  createdByEmail: string
  dueFrom: string
  dueTo: string
  sources: string[]
  mine: boolean
  myWeek: boolean
  tasksLayout: "list" | "board"
  /** Board only: one row of status columns per client. */
  boardByClient: boolean
  onBoardByClient: (on: boolean) => void
  sort: TaskSortKey
  onSort: (sort: TaskSortKey) => void
  clients: ClientOpt[]
  members: MemberOpt[]
  onSearch: (v: string) => void
  onClient: (v: string) => void
  onMba: (v: string) => void
  onAssignee: (v: string) => void
  onUnassigned: () => void
  onCategory: (v: string) => void
  onStatus: (v: string[]) => void
  onPriorities: (v: string[]) => void
  onOverdue: (on: boolean) => void
  onNoClient: (on: boolean) => void
  onCreatedBy: (v: string) => void
  onDueFrom: (v: string) => void
  onDueTo: (v: string) => void
  onSources: (v: string[]) => void
  onMyWeek: (on: boolean) => void
  onLayout: (v: "list" | "board") => void
  onClearAll: () => void
}

/** Q662: one status picker, named by what it shows. */
export function statusPickerLabel(statuses: readonly string[]): string {
  if (statuses.length === 0) return "Everything"
  if (isOpenStatusSet(statuses)) return "Open tasks"
  if (statuses.length === 1 && statuses[0] === "done") return "Done"
  if (statuses.length <= 2) return statuses.map((v) => statusMeta(v).label).join(", ")
  return `${statuses.length} statuses`
}

function memberOptions(members: MemberOpt[], includeUnassigned: boolean) {
  const byName = (a: MemberOpt, b: MemberOpt) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  const active = members.filter((member) => member.active !== false).toSorted(byName)
  const inactive = members.filter((member) => member.active === false).toSorted(byName)
  const toOption = (member: MemberOpt) => ({
    value: member.email,
    label: rosterDisplayName(member),
    keywords: `${rosterDisplayName(member)} ${member.name} ${member.email}`,
  })
  return [
    ...(includeUnassigned ? [{ value: UNASSIGNED, label: "Unassigned" }] : []),
    { value: ALL, label: "Anyone" },
    ...active.map(toOption),
    ...(inactive.length > 0
      ? [
          { value: INACTIVE_HEADING, label: "Inactive", disabled: true },
          ...inactive.map(toOption),
        ]
      : []),
  ]
}

export function TasksFilterBar({
  search,
  clientId,
  mbaFilter,
  mbaPlans,
  assigneeEmail,
  categoryFilter,
  statusFilter,
  priorities,
  showAsap = false,
  overdue,
  unassigned,
  noClient,
  createdByEmail,
  dueFrom,
  dueTo,
  sources,
  mine,
  myWeek,
  tasksLayout,
  boardByClient,
  onBoardByClient,
  sort,
  onSort,
  clients,
  members,
  onSearch,
  onClient,
  onMba,
  onAssignee,
  onUnassigned,
  onCategory,
  onStatus,
  onPriorities,
  onOverdue,
  onNoClient,
  onCreatedBy,
  onDueFrom,
  onDueTo,
  onSources,
  onMyWeek,
  onLayout,
  onClearAll,
}: TasksFilterBarProps) {
  const clientOptions = [
    { value: ALL, label: "All clients" },
    ...clients.map((c) => ({ value: String(c.id), label: c.label })),
  ]
  const assigneeChoices = memberOptions(members, true)
  const creatorChoices = memberOptions(members, false)
  const categoryOptions = [
    { value: ALL, label: "All categories" },
    { value: "none", label: "Uncategorised" },
    ...TASK_CATEGORY_OPTIONS.map((c) => ({ value: c.value, label: c.label })),
  ]
  const clientNumeric = /^\d+$/.test(clientId) ? Number(clientId) : null
  const moreCount =
    (search.trim() ? 1 : 0) +
    (mbaFilter ? 1 : 0) +
    (!mine && !myWeek && (assigneeEmail || unassigned) ? 1 : 0) +
    (categoryFilter ? 1 : 0) +
    (sort !== "due_asc" ? 1 : 0) +
    sources.length +
    (overdue ? 1 : 0) +
    (noClient ? 1 : 0) +
    (createdByEmail ? 1 : 0) +
    (dueFrom ? 1 : 0) +
    (dueTo ? 1 : 0)

  const chips: Array<{ key: string; label: string; onClear: () => void }> = []
  if (search.trim()) {
    chips.push({
      key: "q",
      label: `Search: ${search.trim()}`,
      onClear: () => onSearch(""),
    })
  }
  if (noClient) {
    chips.push({
      key: "no-client",
      label: "No client",
      onClear: () => onNoClient(false),
    })
  } else if (clientId) {
    const name =
      clients.find((c) => String(c.id) === clientId)?.label ?? clientId
    chips.push({ key: "client", label: `Client: ${name}`, onClear: () => onClient("") })
  }
  if (mbaFilter) {
    chips.push({
      key: "mba",
      label: `MBA: ${mbaFilter}`,
      onClear: () => onMba(""),
    })
  }
  if (unassigned && !myWeek) {
    chips.push({
      key: "unassigned",
      label: "Unassigned",
      onClear: () => onAssignee(""),
    })
  } else if (!mine && !myWeek && assigneeEmail) {
    const found = members.find((m) => m.email === assigneeEmail)
    const name = found ? rosterDisplayName(found) : assigneeEmail
    chips.push({
      key: "assignee",
      label: `Assignee: ${name}`,
      onClear: () => onAssignee(""),
    })
  }
  if (createdByEmail) {
    const found = members.find((m) => m.email === createdByEmail)
    const name = found ? rosterDisplayName(found) : createdByEmail
    chips.push({
      key: "created-by",
      label: `Created by: ${name}`,
      onClear: () => onCreatedBy(""),
    })
  }
  if (categoryFilter) {
    chips.push({
      key: "category",
      label:
        categoryFilter === "none"
          ? "Uncategorised"
          : `Category: ${categoryLabel(categoryFilter)}`,
      onClear: () => onCategory(""),
    })
  }
  // The open set is the opening view; the lit status buttons already say so.
  if (!isOpenStatusSet(statusFilter)) {
    for (const status of statusFilter) {
      chips.push({
        key: `status-${status}`,
        label: statusMeta(status).label,
        onClear: () => onStatus(statusFilter.filter((s) => s !== status)),
      })
    }
  }
  for (const priority of priorities) {
    chips.push({
      key: `priority-${priority}`,
      label: `Priority: ${priorityLabel(priority)}`,
      onClear: () => onPriorities(priorities.filter((value) => value !== priority)),
    })
  }
  for (const source of sources) {
    chips.push({
      key: `source-${source}`,
      label: `Source: ${sourceLabel(source)}`,
      onClear: () => onSources(sources.filter((value) => value !== source)),
    })
  }
  if (overdue) {
    chips.push({
      key: "overdue",
      label: "Overdue",
      onClear: () => onOverdue(false),
    })
  }
  if (dueFrom) {
    chips.push({
      key: "due-from",
      label: `Due from: ${dueFrom}`,
      onClear: () => onDueFrom(""),
    })
  }
  if (dueTo) {
    chips.push({
      key: "due-to",
      label: `Due to: ${dueTo}`,
      onClear: () => onDueTo(""),
    })
  }
  if (myWeek) {
    chips.push({
      key: "week",
      label: myWeekChipLabel(),
      onClear: () => onMyWeek(false),
    })
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-card border border-border bg-card px-3 py-2 shadow-e1">
        <Combobox
          id="tasks-client"
          options={clientOptions}
          value={noClient ? ALL : clientId || ALL}
          onValueChange={(v) => onClient(v === ALL ? "" : v)}
          placeholder="Client"
          searchPlaceholder="Search clients…"
          disabled={noClient}
          buttonClassName="h-8 w-[11rem]"
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="h-8 gap-1">
              Status: {statusPickerLabel(statusFilter)}
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuRadioGroup
              value={statusPickerLabel(statusFilter)}
              onValueChange={(v) => {
                if (v === "Open tasks") onStatus([...OPEN_STATUSES])
                else if (v === "Done") onStatus(["done"])
                else if (v === "Everything") onStatus([])
              }}
            >
              <DropdownMenuRadioItem value="Open tasks">Open tasks (not done)</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="Done">Done</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="Everything">Everything</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Pick statuses</DropdownMenuLabel>
            {STATUSES.map((st) => (
              <DropdownMenuCheckboxItem
                key={st.value}
                checked={statusFilter.includes(st.value)}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(on) =>
                  onStatus(on ? [...statusFilter, st.value] : statusFilter.filter((v) => v !== st.value))
                }
              >
                {st.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <MultiSelectCombobox
          id="tasks-priority"
          options={taskPriorityChoices(showAsap || priorities.includes("asap"))
            .toReversed()
            .map((priority) => ({ value: priority.value, label: priority.label }))}
          values={priorities}
          onValuesChange={onPriorities}
          emptyMeansAll
          allSelectedText="Any priority"
          selectAllText="Any priority"
          placeholder="Priority"
          buttonClassName="h-8 w-[9.5rem]"
        />
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="h-8">
              More filters
              {moreCount > 0 ? (
                <Badge variant="secondary" size="sm" className="ml-1.5">
                  {moreCount}
                </Badge>
              ) : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 space-y-3">
            <Input
              id="tasks-search"
              className="h-8"
              placeholder="Search title, description or MBA"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              aria-label="Search title, description or MBA"
            />
            <TaskMbaSelect
              id="tasks-filter-mba"
              hideLabel
              clientId={clientNumeric}
              value={mbaFilter}
              plans={mbaPlans}
              onChange={(mba) => onMba(mba ?? "")}
              buttonClassName="h-8 w-full"
            />
            <div className="space-y-1.5">
              <Label htmlFor="tasks-assignee" className="text-xs text-muted-foreground">
                Assignee (Everyone only)
              </Label>
              <Combobox
                id="tasks-assignee"
                options={assigneeChoices}
                value={
                  mine || myWeek ? ALL : unassigned ? UNASSIGNED : assigneeEmail || ALL
                }
                onValueChange={(v) => {
                  if (v === INACTIVE_HEADING) return
                  if (v === UNASSIGNED) onUnassigned()
                  else onAssignee(v === ALL ? "" : v)
                }}
                placeholder="Assignee"
                searchPlaceholder="Search roster…"
                disabled={mine || myWeek}
                preserveOrder
                buttonClassName="h-8"
              />
            </div>
            <Combobox
              id="tasks-category"
              options={categoryOptions}
              value={categoryFilter || ALL}
              onValueChange={(v) => onCategory(v === ALL ? "" : v)}
              placeholder="Category"
              searchPlaceholder="Search categories…"
              preserveOrder
              buttonClassName="h-8"
            />
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="tasks-overdue" className="cursor-pointer text-xs">
                Overdue
              </Label>
              <Switch
                id="tasks-overdue"
                checked={overdue}
                onCheckedChange={onOverdue}
                aria-label="Overdue"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="tasks-no-client" className="cursor-pointer text-xs">
                No client
              </Label>
              <Switch
                id="tasks-no-client"
                checked={noClient}
                onCheckedChange={onNoClient}
                aria-label="No client"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tasks-created-by" className="text-xs text-muted-foreground">
                Created by
              </Label>
              <Combobox
                id="tasks-created-by"
                options={creatorChoices}
                value={createdByEmail || ALL}
                onValueChange={(v) => {
                  if (v === INACTIVE_HEADING) return
                  onCreatedBy(v === ALL ? "" : v)
                }}
                placeholder="Anyone"
                searchPlaceholder="Search roster…"
                preserveOrder
                buttonClassName="h-8"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="tasks-due-from" className="text-xs text-muted-foreground">
                  Due from
                </Label>
                <Input
                  id="tasks-due-from"
                  type="date"
                  className="h-8"
                  value={dueFrom}
                  onChange={(e) => onDueFrom(e.target.value)}
                  aria-label="Due from"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tasks-due-to" className="text-xs text-muted-foreground">
                  Due to
                </Label>
                <Input
                  id="tasks-due-to"
                  type="date"
                  className="h-8"
                  value={dueTo}
                  onChange={(e) => onDueTo(e.target.value)}
                  aria-label="Due to"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Source</p>
              <ToggleGroup
                type="multiple"
                variant="outline"
                size="sm"
                className="flex flex-wrap justify-start"
                value={sources}
                onValueChange={onSources}
                aria-label="Source"
              >
                {SOURCE_OPTIONS.map((source) => (
                  <ToggleGroupItem
                    key={source.value}
                    value={source.value}
                    aria-label={source.label}
                  >
                    {source.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tasks-sort" className="text-xs text-muted-foreground">
                Sort
              </Label>
              <Select value={sort} onValueChange={(value) => onSort(parseTaskSort(value))}>
                <SelectTrigger id="tasks-sort" className="h-8 w-full" aria-label="Sort tasks">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TASK_SORT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </PopoverContent>
        </Popover>
        <div className="ml-auto flex items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={tasksLayout}
            onValueChange={(v) => {
              if (v === "list" || v === "board") onLayout(v)
            }}
            aria-label="Choose list or board"
          >
            <ToggleGroupItem value="list" className="gap-1.5 px-2.5">
              <LayoutList className="h-4 w-4" aria-hidden />
              List
            </ToggleGroupItem>
            <ToggleGroupItem value="board" className="gap-1.5 px-2.5">
              <Columns3 className="h-4 w-4" aria-hidden />
              Board
            </ToggleGroupItem>
          </ToggleGroup>
          {tasksLayout === "board" ? (
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Switch checked={boardByClient} onCheckedChange={onBoardByClient} aria-label="Rows by client" />
              Rows by client
            </label>
          ) : null}
        </div>
      </div>
      {chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <Badge
              key={chip.key}
              variant="secondary"
              size="sm"
              className={cn("gap-1 font-normal")}
            >
              {chip.label}
              <button
                type="button"
                className="cursor-pointer rounded-sm hover:text-foreground"
                onClick={chip.onClear}
                aria-label={`Clear ${chip.label}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={onClearAll}
          >
            Reset
          </Button>
        </div>
      ) : null}
    </div>
  )
}
