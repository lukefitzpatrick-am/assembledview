"use client"

import { rosterDisplayName } from "@/lib/codex/rosterResolve"
import { useEffect, useMemo, useRef, useState } from "react"
import { useForm, type Resolver } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { format, isValid, parseISO } from "date-fns"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  announceInvalid,
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { SingleDatePicker } from "@/components/ui/single-date-picker"
import { useToast } from "@/components/ui/use-toast"
import { getClientDisplayName } from "@/lib/clients/slug"
import {
  STATUSES,
  TASK_CATEGORIES,
  TASK_CATEGORY_OPTIONS,
  TASK_PRIORITIES,
  isTaskCategory,
  type CodexTask,
  type TaskCategory,
  type TaskPriority,
  type TaskStatus,
  type TaskTemplate,
  type TeamMember,
} from "@/lib/codex/types"

type ClientOption = {
  id: number
  mp_client_name?: string
  client_name?: string
  slug?: string
}

const UNASSIGNED = "__unassigned__"
const NO_TEMPLATE = "__none__"
const NO_RECURRING = "__none__"

const RECURRING_OPTIONS = [
  { value: NO_RECURRING, label: "Does not recur" },
  { value: "monthly:lbd", label: "Monthly — last business day" },
  { value: "monthly:1", label: "Monthly — day 1" },
  { value: "monthly:15", label: "Monthly — day 15" },
  { value: "weekly:mon", label: "Weekly — Monday" },
  { value: "weekly:fri", label: "Weekly — Friday" },
] as const

const taskFormSchema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  client_id: z.number().int().positive("Client is required"),
  mba_number: z.string().optional(),
  status: z.enum([
    "backlog",
    "todo",
    "in_progress",
    "waiting",
    "done",
  ]),
  priority: z.enum(["low", "normal", "high"]),
  category: z.enum(TASK_CATEGORIES),
  assignee_email: z.string().optional(),
  assignee_name: z.string().optional(),
  due_date: z.date().nullable().optional(),
  description: z.string().optional(),
  client_visible: z.boolean(),
  template_id: z.number().int().positive().nullable().optional(),
  recurring_rule: z.string().nullable().optional(),
})

type TaskFormValues = z.infer<typeof taskFormSchema>

function dueDateToFormValue(raw: string | null | undefined): Date | null {
  if (!raw) return null
  const iso = raw.includes("T") ? raw : `${raw}T12:00:00`
  const d = parseISO(iso)
  return isValid(d) ? d : null
}

function dueDateToPayload(d: Date | null | undefined): string | null {
  if (!d || !isValid(d)) return null
  return format(d, "yyyy-MM-dd")
}

export type TaskFormCreatePrefill = {
  title?: string
  client_id?: number
  mba_number?: string
  category?: TaskCategory
  description?: string
}

type TaskFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  task: CodexTask | null
  clients: ClientOption[]
  teamMembers: TeamMember[]
  /** Checklist templates for apply-on-create / series seeds. */
  templates?: TaskTemplate[]
  onSaved: () => void
  /** When creating (task null), merge these into the empty-form defaults. */
  createPrefill?: TaskFormCreatePrefill | null
  /** Called with the new task's id after a create (before onSaved), e.g. to link an email to it. */
  onCreated?: (taskId: number) => Promise<void> | void
}

/** Field labels for the error summary (B58). */
const TASK_FIELD_LABELS = { title: "Title", client_id: "Client", due_date: "Due date", recurring_rule: "Recurring" }

export function TaskFormDialog({
  open,
  onOpenChange,
  task,
  clients,
  teamMembers,
  templates = [],
  onSaved,
  createPrefill = null,
  onCreated,
}: TaskFormDialogProps) {
  const { toast } = useToast()
  const [submitting, setSubmitting] = useState(false)
  const isEdit = Boolean(task)

  const sortedClients = useMemo(
    () =>
      [...clients]
        .map((c) => ({
          id: c.id,
          label: getClientDisplayName(c) || String(c.id),
        }))
        .sort((a, b) =>
          a.label.localeCompare(b.label, undefined, { sensitivity: "base" })
        ),
    [clients]
  )

  const activeMembers = useMemo(
    () =>
      teamMembers
        .filter((m) => m.active)
        .slice()
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
        ),
    [teamMembers]
  )

  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema) as Resolver<TaskFormValues>,
    defaultValues: {
      title: "",
      client_id: 0,
      mba_number: "",
      status: "todo",
      priority: "normal",
      category: "other",
      assignee_email: "",
      assignee_name: "",
      due_date: null,
      description: "",
      client_visible: false,
      template_id: null,
      recurring_rule: null,
    },
  })

  const assigneeEmailValue = form.watch("assignee_email")
  const assigneeNameValue = form.watch("assignee_name")
  const recurringRuleValue = form.watch("recurring_rule")
  const templateIdValue = form.watch("template_id")
  const clientIdValue = form.watch("client_id")
  const recurringBlocked =
    !isEdit &&
    Boolean(recurringRuleValue?.trim()) &&
    (!(templateIdValue != null && templateIdValue > 0) ||
      !(clientIdValue > 0))

  const assigneeOptions = useMemo(() => {
    const currentEmail = (assigneeEmailValue || "").trim().toLowerCase()
    if (
      currentEmail &&
      !activeMembers.some((m) => m.email.toLowerCase() === currentEmail)
    ) {
      const inactive = teamMembers.find(
        (m) => m.email.toLowerCase() === currentEmail
      )
      const orphan: TeamMember = {
        id: inactive?.id ?? -1,
        email: inactive?.email ?? (assigneeEmailValue || currentEmail),
        name: inactive?.name || assigneeNameValue || currentEmail,
        role_title: inactive?.role_title ?? null,
        active: inactive?.active ?? false,
        capacity_notes: inactive?.capacity_notes ?? null,
        working_style: inactive?.working_style ?? null,
        default_client_ids: inactive?.default_client_ids ?? [],
        created_at: inactive?.created_at ?? "",
        updated_at: inactive?.updated_at ?? "",
      }
      return [orphan, ...activeMembers]
    }
    return activeMembers
  }, [
    activeMembers,
    teamMembers,
    assigneeEmailValue,
    assigneeNameValue,
  ])

  const wasOpenRef = useRef(false)
  const applyGenRef = useRef(0)
  const taskRef = useRef(task)
  const activeMembersRef = useRef(activeMembers)
  const createPrefillRef = useRef(createPrefill)
  taskRef.current = task
  activeMembersRef.current = activeMembers
  createPrefillRef.current = createPrefill

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current
    wasOpenRef.current = open
    if (!justOpened) return

    const gen = ++applyGenRef.current
    const openedTask = taskRef.current
    const members = activeMembersRef.current
    const prefill = createPrefillRef.current

    const applyDefaults = async () => {
      let meEmail = ""
      let meName = ""
      try {
        const res = await fetch("/api/me")
        if (res.ok) {
          const data = await res.json()
          meEmail =
            typeof data?.user?.email === "string" ? data.user.email : ""
          meName = typeof data?.user?.name === "string" ? data.user.name : ""
        }
      } catch {
        // Prefill is optional
      }
      if (gen !== applyGenRef.current) return

      if (openedTask) {
        const category: TaskCategory = isTaskCategory(openedTask.category)
          ? openedTask.category
          : "other"
        form.reset({
          title: openedTask.title ?? "",
          client_id: Number(openedTask.client_id),
          mba_number: openedTask.mba_number ?? "",
          status: (openedTask.status as TaskStatus) || "todo",
          priority: (openedTask.priority as TaskPriority) || "normal",
          category,
          assignee_email: openedTask.assignee_email ?? "",
          assignee_name: openedTask.assignee_name ?? "",
          due_date: dueDateToFormValue(openedTask.due_date),
          description: openedTask.description ?? "",
          client_visible: Boolean(openedTask.client_visible),
          template_id: openedTask.template_id ?? null,
          recurring_rule: openedTask.recurring_rule ?? null,
        })
      } else {
        const meLower = meEmail.trim().toLowerCase()
        const rosterMatch = members.find(
          (m) => m.email.toLowerCase() === meLower
        )
        const prefillCategory =
          prefill?.category && isTaskCategory(prefill.category)
            ? prefill.category
            : "other"
        const prefillClientId =
          typeof prefill?.client_id === "number" &&
          Number.isFinite(prefill.client_id) &&
          prefill.client_id > 0
            ? prefill.client_id
            : 0
        form.reset({
          title: prefill?.title?.trim() || "",
          client_id: prefillClientId,
          mba_number: prefill?.mba_number?.trim() || "",
          status: "todo",
          priority: "normal",
          category: prefillCategory,
          assignee_email: rosterMatch?.email ?? meEmail,
          assignee_name: rosterMatch?.name ?? (meName || meEmail),
          due_date: null,
          description: prefill?.description ?? "",
          client_visible: false,
          template_id: null,
          recurring_rule: null,
        })
      }
    }

    void applyDefaults()
  }, [open, form])

  const onSubmit = form.handleSubmit(async (values) => {
    const recurring = values.recurring_rule?.trim()
    if (
      !isEdit &&
      recurring &&
      (!(values.template_id != null && values.template_id > 0) ||
        !(values.client_id > 0))
    ) {
      return
    }
    setSubmitting(true)
    try {
      if (isEdit && task) {
        const dirty = form.formState.dirtyFields
        const patch: Record<string, unknown> = {}
        if (dirty.title) patch.title = values.title
        if (dirty.client_id) patch.client_id = values.client_id
        if (dirty.mba_number) patch.mba_number = values.mba_number || null
        if (dirty.status) patch.status = values.status
        if (dirty.priority) patch.priority = values.priority
        if (dirty.category) patch.category = values.category
        if (dirty.assignee_email || dirty.assignee_name) {
          patch.assignee_email = values.assignee_email || null
          patch.assignee_name = values.assignee_name || null
        }
        if (dirty.due_date) patch.due_date = dueDateToPayload(values.due_date)
        if (dirty.description) patch.description = values.description || null
        if (dirty.client_visible) patch.client_visible = values.client_visible
        if (dirty.template_id) patch.template_id = values.template_id
        if (dirty.recurring_rule) {
          patch.recurring_rule = values.recurring_rule || null
        }

        if (Object.keys(patch).length === 0) {
          onOpenChange(false)
          return
        }

        const res = await fetch(
          `/api/codex/tasks/${encodeURIComponent(String(task.id))}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          }
        )
        if (!res.ok) {
          const body = await res.json().catch(() => null)
          throw new Error(
            (body && typeof body === "object" && "message" in body
              ? String((body as { message?: string }).message)
              : null) || "Failed to update task"
          )
        }
        toast({ title: "Task updated" })
      } else {
        const payload = {
          title: values.title,
          client_id: values.client_id,
          mba_number: values.mba_number || null,
          status: values.status,
          priority: values.priority,
          category: values.category,
          assignee_email: values.assignee_email || null,
          assignee_name: values.assignee_name || null,
          due_date: dueDateToPayload(values.due_date),
          description: values.description || null,
          client_visible: values.client_visible,
          template_id: values.template_id || null,
          recurring_rule: values.recurring_rule || null,
        }
        const res = await fetch("/api/codex/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        if (!res.ok) {
          const body = await res.json().catch(() => null)
          throw new Error(
            (body && typeof body === "object" && "message" in body
              ? String((body as { message?: string }).message)
              : null) || "Failed to create task"
          )
        }
        if (onCreated) {
          const created = (await res.json().catch(() => null)) as { id?: unknown } | null
          const id = Number(created?.id)
          if (Number.isSafeInteger(id) && id > 0) await onCreated(id)
        }
        toast({ title: "Task created" })
      }
      onOpenChange(false)
      onSaved()
    } catch (error) {
      console.error("Task form submit failed:", error)
      toast({
        title: isEdit ? "Could not update task" : "Could not create task",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }, announceInvalid(TASK_FIELD_LABELS))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit task" : "New task"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update fields and save. Only changed fields are sent."
              : "Create an internal task. Leave client-visible off for internal work."}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Title</FormLabel>
                  <FormControl>
                    <Input placeholder="Follow up on IO" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="client_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Client</FormLabel>
                  <Select
                    value={
                      field.value > 0 ? String(field.value) : undefined
                    }
                    onValueChange={(v) => field.onChange(Number(v))}
                  >
                    <FormControl>
                      {/* ref: a failed save can focus the client (B58). */}
                      <SelectTrigger ref={field.ref}>
                        <SelectValue placeholder="Select client" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {sortedClients.map(({ id, label }) => (
                        <SelectItem key={id} value={String(id)}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Status</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {STATUSES.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Priority</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {TASK_PRIORITIES.map((p) => (
                          <SelectItem key={p.value} value={p.value}>
                            {p.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="category"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Category</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {TASK_CATEGORY_OPTIONS.map((c) => (
                          <SelectItem key={c.value} value={c.value}>
                            {c.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="assignee_email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Assignee</FormLabel>
                    <Select
                      value={field.value?.trim() ? field.value : UNASSIGNED}
                      onValueChange={(v) => {
                        if (v === UNASSIGNED) {
                          form.setValue("assignee_email", "", {
                            shouldDirty: true,
                          })
                          form.setValue("assignee_name", "", {
                            shouldDirty: true,
                          })
                          return
                        }
                        const member = assigneeOptions.find((m) => m.email === v)
                        form.setValue("assignee_email", v, {
                          shouldDirty: true,
                        })
                        form.setValue(
                          "assignee_name",
                          member?.name ?? "",
                          { shouldDirty: true }
                        )
                      }}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select assignee" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
                        {assigneeOptions.map((m) => (
                          <SelectItem key={`${m.id}-${m.email}`} value={m.email}>
                            {rosterDisplayName(m)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="mba_number"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>MBA number</FormLabel>
                  <FormControl>
                    <Input placeholder="Optional" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="due_date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Due date</FormLabel>
                  <FormControl>
                    <SingleDatePicker
                      value={field.value ?? null}
                      onChange={(d) => field.onChange(d ?? null)}
                      dateFormat="dd MMM yyyy"
                      placeholder={<span>Pick due date</span>}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="template_id"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Template</FormLabel>
                  <Select
                    value={
                      field.value != null && field.value > 0
                        ? String(field.value)
                        : NO_TEMPLATE
                    }
                    onValueChange={(v) => {
                      if (v === NO_TEMPLATE) {
                        field.onChange(null)
                        return
                      }
                      field.onChange(Number(v))
                    }}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="No template" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value={NO_TEMPLATE}>No template</SelectItem>
                      {templates.map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    {isEdit
                      ? "Links this task to a template (does not re-copy checklist)."
                      : "Copies the template checklist onto the new task."}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="recurring_rule"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Recurring</FormLabel>
                  <Select
                    value={field.value?.trim() ? field.value : NO_RECURRING}
                    onValueChange={(v) => {
                      field.onChange(v === NO_RECURRING ? null : v)
                    }}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder="Does not recur" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {RECURRING_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Series seed — requires a template. Cron creates one task per
                    period (Sydney).
                  </FormDescription>
                  <FormMessage>
                    {recurringBlocked
                      ? "Recurring rule requires a template and a client."
                      : null}
                  </FormMessage>
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={4}
                      placeholder="Notes / context"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="client_visible"
              render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between rounded-input border border-border px-3 py-2">
                  <div className="space-y-0.5 pr-3">
                    <FormLabel>Client visible</FormLabel>
                    <FormDescription>
                      Client can see this task later — leave off for internal
                      work
                    </FormDescription>
                  </div>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      aria-label="Client visible"
                    />
                  </FormControl>
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting || recurringBlocked}
              >
                {submitting
                  ? isEdit
                    ? "Saving…"
                    : "Creating…"
                  : isEdit
                    ? "Save changes"
                    : "Create task"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
