"use client"

import { useState, useEffect } from "react"
import { useForm, useFieldArray } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { format } from "date-fns"
import { useUnsavedChangesPrompt } from "@/hooks/use-unsaved-changes-prompt"
import { UnsavedLeaveDialog } from "@/components/ui/UnsavedLeaveDialog"
import { useRouter } from "next/navigation"
import { PageHeader } from "@/components/layout/PageHeader"
import { filenameFromContentDisposition } from "@/lib/http/contentDisposition"
import { ScopeFooterBar } from "@/app/scopes-of-work/_components/ScopeFooterBar"
import { ScopeTextSectionFields, ScopeTypeFields, SectionTip, useScopeTemplates } from "@/app/scopes-of-work/_components/ScopeTypeFields"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Field } from "@/components/ui/field"
import { Combobox } from "@/components/ui/combobox"
import { SingleDatePicker } from "@/components/ui/single-date-picker"
import { Plus, Trash2, Download, Save } from "lucide-react"
import { cn } from "@/lib/utils"
import { toast } from "@/components/ui/use-toast"
import {
  applyClientsFetchResult,
  fetchClientsList,
} from "@/lib/clients/fetchClientsList"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatAUD } from "@/lib/format/money"
import { formArrayErrorMessage } from "@/lib/scopes/formArrayError"
import { scopeBreakdownCheck } from "@/lib/scopes/scopeBreakdownCheck"
import { normaliseScopeCostRows, SCOPE_TEXT_SECTIONS, scopeCreateSchema, scopeValidationToastDescription, type ScopeFormValues } from "@/lib/scopes/scopeForm"
import { addMonthsISO } from "@/lib/dates/civil"
import { SCOPE_CREATE_STAGES } from "@/lib/scopes/scopeStage"
import { scopeMonthYearOptions } from "@/lib/scopes/scopeListHelpers"
import { getMelbourneMonthISO } from "@/lib/dates/melbourne"
import { scopeTypeLabel, BILL_SHAPES, type TemplateTextKey } from "@/lib/scopes/scopeTemplates"
import type { ScopeDraft } from "@/lib/scopes/scopeDraft"
import { clientFeatureOn } from "@/lib/features/client"
import { ScopeAvaBriefStep, ScopeAvaSectionTools } from "@/app/scopes-of-work/_components/ScopeAvaDraft"

// Q201: create in steps. Step 2 is the brief and AVA draft (Q219/Q220).
// Every step stays mounted so the form keeps its values and validates as one.
const STEPS = [
  { label: "Client and type", fields: ["client_name", "contact_name", "contact_email", "scope_date", "project_name", "project_status", "scope_type", "bill_shape", "valued_at"] },
  { label: "Brief and AVA draft", fields: [] as string[] },
  { label: "Sections", fields: SCOPE_TEXT_SECTIONS.map((s) => s.key as string) },
  { label: "Money", fields: ["cost", "billing_schedule", "payment_terms_and_conditions"] },
  { label: "Check and download", fields: [] as string[] },
]


interface Client {
  id: number
  mp_client_name: string
  mbaidentifier: string
}

export default function CreateScopePage() {
  const router = useRouter()
  const [clients, setClients] = useState<Client[]>([])
  const [clientsError, setClientsError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [selectedClient, setSelectedClient] = useState<Client | null>(null)
  const [scopeId, setScopeId] = useState<string>("")
  const [scopeIdError, setScopeIdError] = useState(false)
  const [step, setStep] = useState(0)
  const avaOn = clientFeatureOn("scope_ava_drafting")
  // Sections AVA filled, and which of those a person has checked (Q219: save waits for every one).
  const [avaDrafted, setAvaDrafted] = useState<Set<TemplateTextKey>>(new Set())
  const [avaReviewed, setAvaReviewed] = useState<Set<TemplateTextKey>>(new Set())
  const avaPending = [...avaDrafted].filter((k) => !avaReviewed.has(k))
  const markReviewed = (key: TemplateTextKey) => setAvaReviewed((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  const goToStep = (i: number) => {
    setStep(i)
    window.scrollTo({ top: 0 })
  }
  const fillFromAva = (draft: ScopeDraft) => {
    for (const [key, text] of Object.entries(draft.sections) as Array<[TemplateTextKey, string]>) {
      form.setValue(key, text, { shouldDirty: true })
    }
    if (draft.fee_lines.length) {
      form.setValue(
        "cost",
        draft.fee_lines.map((f) => ({ expense_category: "", description: f.description, cost: f.cost })),
        { shouldDirty: true },
      )
    }
    setAvaDrafted(new Set(Object.keys(draft.sections) as TemplateTextKey[]))
    setAvaReviewed(new Set())
    goToStep(2)
  }

  const form = useForm<ScopeFormValues>({
    resolver: zodResolver(scopeCreateSchema),
    defaultValues: {
      client_name: "",
      contact_name: "",
      contact_email: "",
      scope_date: new Date(),
      scope_version: 1,
      scope_type: "",
      bill_shape: "",
      valued_at: 0,
      project_name: "",
      project_status: "Draft",
      project_overview: "",
      deliverables: "",
      tasks_steps: "",
      timelines: "",
      responsibilities: "",
      requirements: "",
      assumptions: "",
      exclusions: "",
      cost: [
        { expense_category: "", description: "", cost: 0 },
      ],
      payment_terms_and_conditions: "",
      billing_schedule: [{
        month: getMelbourneMonthISO(),
        cost: 0,
      }],
    },
  })

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "cost",
  })

  const { fields: billingFields, append: appendBilling, remove: removeBilling } = useFieldArray({
    control: form.control,
    name: "billing_schedule",
  })

  const monthYearOptions = scopeMonthYearOptions()

  // Fetch clients
  useEffect(() => {
    const loadClients = async () => {
      try {
        setIsLoading(true)
        const result = await fetchClientsList<Client>()
        const ui = applyClientsFetchResult(result)
        setClients(ui.clients)
        setClientsError(ui.clientsError)
        if (ui.clientsError) {
          toast({
            title: "Error",
            description: ui.clientsError,
            variant: "destructive",
          })
        }
      } catch (error) {
        console.error("Error fetching clients:", error)
        setClients([])
        setClientsError("Client list unavailable — try again")
        toast({
          title: "Error",
          description: "Failed to load clients",
          variant: "destructive",
        })
      } finally {
        setIsLoading(false)
      }
    }
    void loadClients()
  }, [])

  const scopeIdFailureToast = () => {
    toast({
      title: "Error",
      description: "Could not generate a scope ID — retry or refresh",
      variant: "destructive",
    })
  }

  // Generate scope ID when client is selected
  useEffect(() => {
    const generateScopeId = async () => {
      if (!selectedClient?.mbaidentifier) {
        setScopeId("")
        setScopeIdError(false)
        return
      }

      setScopeId("")
      setScopeIdError(false)

      try {
        const response = await fetch("/api/scopes-of-work/generate-scope-id", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mbaIdentifier: selectedClient.mbaidentifier,
            clientName: selectedClient.mp_client_name,
          }),
        })
        if (!response.ok) {
          setScopeIdError(true)
          scopeIdFailureToast()
          return
        }
        const data = await response.json()
        const id = data.scopeId || ""
        if (!id) {
          setScopeIdError(true)
          scopeIdFailureToast()
          return
        }
        setScopeId(id)
      } catch (error) {
        console.error("Error generating scope ID:", error)
        setScopeIdError(true)
        scopeIdFailureToast()
      }
    }
    generateScopeId()
  }, [selectedClient])

  // Watch client name to set selected client
  const clientName = form.watch("client_name")
  useEffect(() => {
    if (clientName) {
      const client = clients.find(c => c.mp_client_name === clientName)
      setSelectedClient(client || null)
    }
  }, [clientName, clients])

  const scopeTemplates = useScopeTemplates()
  const scopeTemplate = scopeTemplates?.find((t) => t.scope_type === form.watch("scope_type"))

  // Calculate total cost
  const watchedCost = form.watch("cost")
  const watchedBilling = form.watch("billing_schedule")
  const totalCost = watchedCost.reduce((sum, item) => sum + (Number(item.cost) || 0), 0)
  // Warning only: `cost` has no fixed meaning, so a mismatch never blocks Save.
  const breakdown = scopeBreakdownCheck({ cost: watchedCost, billing_schedule: watchedBilling })
  const filledSections = SCOPE_TEXT_SECTIONS.filter((sec) => String(form.watch(sec.key) ?? "").trim() !== "").length

  const handleCostChange = (index: number, field: "expense_category" | "description" | "cost", value: string | number) => {
    const currentCost = form.getValues("cost")
    currentCost[index] = {
      ...currentCost[index],
      [field]: value,
    }
    form.setValue("cost", currentCost)
  }

  const handleCostBlur = (index: number) => {
    const currentCost = form.getValues("cost")
    const costValue = currentCost[index].cost
    const numericValue = parseFloat(String(costValue ?? "").replace(/[^0-9.]/g, "")) || 0
    if (currentCost[index].cost !== numericValue) {
      currentCost[index].cost = numericValue
      form.setValue("cost", currentCost)
    }
  }

  const onSubmit = async (data: ScopeFormValues) => {
    if (clientsError) {
      toast({
        title: "Save disabled",
        description: clientsError,
        variant: "destructive",
      })
      return
    }
    setIsSaving(true)
    try {
      const response = await fetch("/api/scopes-of-work", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          scope_date: format(data.scope_date, "yyyy-MM-dd"),
          scope_id: scopeId,
        }),
      })

      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        throw new Error(err?.error || "Failed to save scope of work")
      }

      toast({
        title: "Success",
        description: "Scope of work created successfully",
      })

      router.push("/scopes-of-work")
    } catch (error) {
      console.error("Error saving scope:", error)
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to save scope of work",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const onInvalid = (errors: unknown) => {
    // Jump to the first step with a failing field.
    const keys = Object.keys((errors ?? {}) as Record<string, unknown>)
    const first = STEPS.findIndex((st) => st.fields.some((f) => keys.includes(f)))
    if (first >= 0) {
      setStep(first)
      // Focus once the step is visible; a hidden field cannot take focus.
      const key = keys.find((k) => STEPS[first].fields.includes(k))
      requestAnimationFrame(() => key && form.setFocus(key as keyof ScopeFormValues))
    }
    toast({
      title: "Scope not saved",
      description: scopeValidationToastDescription(errors),
      variant: "destructive",
    })
  }

  // Save always coerces typed costs to numbers, then validates, and names
  // the failing fields in a toast. Used by the footer button and Enter.
  const handleSave = () => {
    if (avaPending.length) {
      toast({ title: "Check AVA's sections first", description: "Press Looks right or edit each section AVA drafted.", variant: "destructive" })
      goToStep(2)
      return
    }
    const normalised = normaliseScopeCostRows({
      cost: form.getValues("cost"),
      billing_schedule: form.getValues("billing_schedule"),
    })
    form.setValue("cost", normalised.cost)
    form.setValue("billing_schedule", normalised.billing_schedule)
    void form.handleSubmit(onSubmit, onInvalid)()
  }

  const handleDownload = async () => {
    setIsDownloading(true)
    try {
      const formData = form.getValues()
      const response = await fetch("/api/scopes-of-work/generate-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          scope_id: scopeId,
          scope_date: format(formData.scope_date, "yyyy-MM-dd"),
        }),
      })

      if (!response.ok) {
        throw new Error("Failed to generate PDF")
      }

      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = filenameFromContentDisposition(response.headers.get("Content-Disposition"), `Scope_${formData.client_name}_${formData.project_name}.pdf`)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)

      toast({
        title: "Success",
        description: "PDF downloaded successfully",
      })
    } catch (error) {
      console.error("Error downloading PDF:", error)
      toast({
        title: "Error",
        description: "Failed to generate PDF",
        variant: "destructive",
      })
    } finally {
      setIsDownloading(false)
    }
  }

  // UX2: leaving with unsaved edits asks first (links, back, closing the tab).
  const { isOpen: leaveOpen, confirmNavigation, stayOnPage } = useUnsavedChangesPrompt(
    form.formState.isDirty && !isSaving,
  )

  return (
    <div className="w-full min-h-screen pb-24">
      <UnsavedLeaveDialog open={leaveOpen} onStay={stayOnPage} onLeave={confirmNavigation} />
      <div className="w-full px-4 py-6 space-y-6">
        <div className="flex justify-between items-center">
          <PageHeader title="Create Scope of Work" />
        </div>

        <nav aria-label="Create steps">
          <ol className="flex flex-wrap gap-2">
            {STEPS.map((st, i) => (
              <li key={st.label}>
                <Button
                  type="button"
                  variant={i === step ? "default" : "outline"}
                  size="sm"
                  aria-current={i === step ? "step" : undefined}
                  onClick={() => goToStep(i)}
                >
                  {i + 1}. {st.label}
                </Button>
              </li>
            ))}
          </ol>
        </nav>

        <Form {...form}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleSave()
            }}
            className="space-y-6"
          >
            <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
            <div className="min-w-0 space-y-6">
            <div className={cn("space-y-6", step !== 0 && "hidden")}>
            <Card>
              <CardHeader>
                <CardTitle>Client Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name="client_name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Client Name</FormLabel>
                        <FormControl>
                          {clientsError ? (
                            <p role="alert" className="rounded-input border border-status-critical-fg/30 bg-status-critical/10 px-3 py-2 text-sm text-status-critical-fg">
                              {clientsError}
                            </p>
                          ) : (
                          <Combobox
                            value={clients.find((client) => client.mp_client_name === field.value)?.id.toString() || ""}
                            onValueChange={(value) => {
                              const selectedClient = clients.find((client) => client.id.toString() === value)
                              if (selectedClient) {
                                field.onChange(selectedClient.mp_client_name)
                              }
                            }}
                            placeholder="Select client"
                            searchPlaceholder="Search clients..."
                            emptyText={isLoading ? "Loading clients…" : "No clients available."}
                            options={clients.map((client) => ({
                              value: client.id.toString(),
                              label: client.mp_client_name,
                              keywords: client.mbaidentifier,
                            }))}
                          />
                          )}
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="contact_name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Contact Name</FormLabel>
                        <FormControl>
                          <Input {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="contact_email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Contact Email</FormLabel>
                        <FormControl>
                          <Input type="email" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="scope_date"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Scope Date</FormLabel>
                        <FormControl>
                          <SingleDatePicker
                            ref={field.ref}
                            name={field.name}
                            onBlur={field.onBlur}
                            value={field.value}
                            onChange={field.onChange}
                            className={cn(
                              "w-full pl-3 text-left font-normal",
                              !field.value && "text-muted-foreground"
                            )}
                            calendarContext="general"
                            dateFormat="PPP"
                            placeholder={<span>Pick a date</span>}
                            iconClassName="ml-auto h-4 w-4 opacity-50"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="scope_version"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Scope Version</FormLabel>
                        <FormControl>
                          <Input type="number" {...field} readOnly value={field.value} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="space-y-2">
                    <FormLabel>Scope ID</FormLabel>
                    <Input
                      value={scopeId}
                      readOnly
                      placeholder={
                        scopeIdError
                          ? "Could not generate — retry or refresh"
                          : "Will be generated after selecting client"
                      }
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Project Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="project_name"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Project Name</FormLabel>
                        <FormControl>
                          <Input {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="project_status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Stage</FormLabel>
                        <FormControl>
                          <Combobox
                            value={field.value}
                            onValueChange={field.onChange}
                            placeholder="Select stage"
                            searchPlaceholder="Search stages..."
                            options={SCOPE_CREATE_STAGES.map((stage) => ({ value: stage, label: stage }))}
                          />
                        </FormControl>
                        <p className="text-xs text-muted-foreground">Sign, start or close it from the scope page after saving.</p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <ScopeTypeFields templates={scopeTemplates} prefillOnPick={true} />
                <p className="rounded-card bg-surface-panel px-3 py-2 text-xs text-muted-foreground">
                  A media retainer is never a scope. Media management fees sit on the client record.
                </p>
              </CardContent>
            </Card>
            </div>

            <div className={cn("space-y-6", step !== 1 && "hidden")}>
            <Card>
              <CardHeader>
                <CardTitle>Brief and AVA draft</CardTitle>
              </CardHeader>
              <CardContent>
                <ScopeAvaBriefStep
                  enabled={avaOn}
                  clientName={form.watch("client_name")}
                  scopeType={form.watch("scope_type")}
                  onFill={fillFromAva}
                />
              </CardContent>
            </Card>
            </div>

            <div className={cn("space-y-6", step !== 2 && "hidden")}>

            <Card>
              <CardHeader>
                <CardTitle>Project Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {avaPending.length ? (
                  <p role="status" className="rounded-card bg-surface-panel px-3 py-2 text-sm">
                    Check {avaPending.length} AVA section{avaPending.length === 1 ? "" : "s"} before saving: press Looks right or edit the text.
                  </p>
                ) : null}
                <ScopeTextSectionFields
                  guidance={scopeTemplate?.guidance}
                  onEdit={markReviewed}
                  renderExtra={(key) => (
                    <ScopeAvaSectionTools
                      sectionKey={key}
                      drafted={avaDrafted.has(key)}
                      reviewed={avaReviewed.has(key)}
                      enabled={avaOn}
                      clientName={form.watch("client_name")}
                      scopeType={form.watch("scope_type")}
                      current={String(form.watch(key) ?? "")}
                      onReviewed={() => markReviewed(key)}
                      onReplace={(text) => {
                        form.setValue(key, text, { shouldDirty: true })
                        markReviewed(key)
                      }}
                    />
                  )}
                />
              </CardContent>
            </Card>
            </div>

            <div className={cn("space-y-6", step !== 3 && "hidden")}>
            <Card>
              <CardHeader>
                <CardTitle>Cost Breakdown</CardTitle>
              </CardHeader>
              <CardContent>
                <Field
                  label="Cost rows"
                  error={formArrayErrorMessage(form.formState.errors.cost)}
                  className="space-y-3"
                >
                  {() => (
                <div className="overflow-x-auto">
                  <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Expense Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fields.map((field, index) => (
                      <TableRow key={field.id}>
                        <TableCell>
                          <FormField
                            control={form.control}
                            name={`cost.${index}.expense_category`}
                            render={({ field: formField }) => (
                              <Input
                                {...formField}
                                placeholder="Category"
                              />
                            )}
                          />
                        </TableCell>
                        <TableCell>
                          <FormField
                            control={form.control}
                            name={`cost.${index}.description`}
                            render={({ field: formField }) => (
                              <Input
                                {...formField}
                                placeholder="Description"
                              />
                            )}
                          />
                        </TableCell>
                        <TableCell>
                          <FormField
                            control={form.control}
                            name={`cost.${index}.cost`}
                            render={({ field: formField }) => (
                              <Input
                                type="text"
                                {...formField}
                                value={formField.value || ""}
                                onChange={(e) => {
                                  const value = e.target.value.replace(/[^0-9.]/g, "")
                                  formField.onChange(value)
                                }}
                                onBlur={() => {
                                  formField.onBlur()
                                  handleCostBlur(index)
                                }}
                                placeholder="$0.00"
                                className="text-right"
                              />
                            )}
                          />
                        </TableCell>
                        <TableCell>
                          {fields.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => remove(index)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={2} className="text-right font-bold">
                        TOTAL (EX GST):
                      </TableCell>
                      <TableCell className="text-right font-bold">
                        {formatAUD(totalCost)}
                      </TableCell>
                      <TableCell></TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
                </div>
                  )}
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  onClick={() => append({ expense_category: "", description: "", cost: 0 })}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Row
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Payment Terms and Conditions</CardTitle>
              </CardHeader>
              <CardContent>
                <FormField
                  control={form.control}
                  name="payment_terms_and_conditions"
                  render={({ field }) => (
                    <FormItem>
                      <SectionTip text={scopeTemplate?.guidance.payment_terms_and_conditions} />
                      <FormControl>
                        <Textarea
                          {...field}
                          className="min-h-[120px]"
                          placeholder="Enter payment terms and conditions..."
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Billing Schedule</CardTitle>
              </CardHeader>
              <CardContent>
                <Field
                  label="Billing months"
                  error={formArrayErrorMessage(form.formState.errors.billing_schedule)}
                  className="space-y-3"
                >
                  {() => (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Month</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {billingFields.map((field, index) => (
                      <TableRow key={field.id}>
                        <TableCell>
                          <FormField
                            control={form.control}
                            name={`billing_schedule.${index}.month`}
                            render={({ field: formField }) => (
                              <FormItem>
                                <FormControl>
                                  <Combobox
                                    value={formField.value}
                                    onValueChange={formField.onChange}
                                    placeholder="Select month"
                                    searchPlaceholder="Search months..."
                                    options={monthYearOptions.map((option) => ({
                                      value: option.value,
                                      label: option.label,
                                    }))}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </TableCell>
                        <TableCell>
                          <FormField
                            control={form.control}
                            name={`billing_schedule.${index}.cost`}
                            render={({ field: formField }) => (
                              <FormItem>
                                <FormControl>
                                  <Input
                                    type="text"
                                    {...formField}
                                    value={formField.value || ""}
                                    onChange={(e) => {
                                      const value = e.target.value.replace(/[^0-9.]/g, "")
                                      formField.onChange(value)
                                    }}
                                    onBlur={() => {
                                      formField.onBlur()
                                      const currentBilling = form.getValues("billing_schedule")
                                      const costValue = currentBilling[index].cost
                                      const numericValue = parseFloat(String(costValue ?? "").replace(/[^0-9.]/g, "")) || 0
                                      if (currentBilling[index].cost !== numericValue) {
                                        currentBilling[index].cost = numericValue
                                        form.setValue("billing_schedule", currentBilling)
                                      }
                                    }}
                                    placeholder="$0.00"
                                    className="text-right"
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        </TableCell>
                        <TableCell>
                          {billingFields.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => removeBilling(index)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                  )}
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  onClick={() => {
                    const currentBilling = form.getValues("billing_schedule")
                    const lastMonth = currentBilling.length > 0 
                      ? currentBilling[currentBilling.length - 1].month 
                      : getMelbourneMonthISO()
                    const nextMonth = addMonthsISO(lastMonth, 1)
                    appendBilling({ month: nextMonth, cost: 0 })
                  }}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Row
                </Button>
              </CardContent>
            </Card>
            {!breakdown.matches ? (
              <div
                role="status"
                className="rounded-card border border-status-warning/40 bg-surface-panel px-3 py-2 text-sm text-status-warning-foreground"
              >
                <p className="font-medium">Cost lines and billing schedule differ</p>
                <p>
                  Cost lines total {formatAUD(breakdown.costTotal)}. Billing schedule totals{" "}
                  {formatAUD(breakdown.scheduleTotal)}. You can still save.
                </p>
              </div>
            ) : null}
            </div>
            <div className={cn("space-y-6", step !== 4 && "hidden")}>
              <Card>
                <CardHeader>
                  <CardTitle>Check before you save</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p>
                    Sections filled: {filledSections} of {SCOPE_TEXT_SECTIONS.length}.
                    {filledSections < SCOPE_TEXT_SECTIONS.length ? " Empty sections are left off the document." : ""}
                  </p>
                  <p>Save it as {form.watch("project_status") || "Draft"}, then download the PDF to send. Sign, start or close it from the scope page.</p>
                </CardContent>
              </Card>
            </div>
            </div>
            <aside aria-label="Summary" className="h-fit rounded-card bg-surface-panel p-4 text-sm lg:sticky lg:top-4">
              <h2 className="mb-2 font-semibold">Summary</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">Client</dt>
                <dd className="text-right">{form.watch("client_name") || "None"}</dd>
                <dt className="text-muted-foreground">Project</dt>
                <dd className="text-right">{form.watch("project_name") || "None"}</dd>
                <dt className="text-muted-foreground">Type</dt>
                <dd className="text-right">
                  {[scopeTypeLabel(form.watch("scope_type")), BILL_SHAPES.find((b) => b.key === form.watch("bill_shape"))?.label]
                    .filter(Boolean)
                    .join(", ") || "None"}
                </dd>
                <dt className="text-muted-foreground">Fees</dt>
                <dd className="num text-right font-semibold">{formatAUD(totalCost)}</dd>
                <dt className="text-muted-foreground">Billing schedule</dt>
                <dd className={cn("num text-right", breakdown.matches ? "text-status-on-track-fg" : "text-status-behind-fg")}>
                  {formatAUD(breakdown.scheduleTotal)} {breakdown.matches ? "matches" : "differs"}
                </dd>
                <dt className="text-muted-foreground">Scope ID</dt>
                <dd className="num text-right font-mono text-xs">{scopeId || "After client"}</dd>
              </dl>
            </aside>
            </div>
          </form>
        </Form>
      </div>

      {/* Sticky Footer */}
      <ScopeFooterBar>
          <Button type="button" variant="outline" disabled={step === 0} onClick={() => goToStep(step - 1)}>
            Back
          </Button>
          {step < STEPS.length - 1 ? (
            <Button type="button" variant="outline" onClick={() => goToStep(step + 1)}>
              Next: {STEPS[step + 1].label}
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={handleDownload}
            disabled={isDownloading}
          >
            <Download className="mr-2 h-4 w-4" />
            {isDownloading ? "Downloading..." : "Download Scope"}
          </Button>
          <Button
            onClick={handleSave}
            disabled={isSaving || Boolean(clientsError) || (Boolean(selectedClient) && !scopeId)}
          >
            <Save className="mr-2 h-4 w-4" />
            {isSaving ? "Saving…" : "Save Scope"}
          </Button>
      </ScopeFooterBar>
    </div>
  )
}

