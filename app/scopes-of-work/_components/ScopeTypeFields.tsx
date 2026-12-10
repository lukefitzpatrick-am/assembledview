"use client"

import { useEffect, useState, type ReactNode } from "react"
import { useFormContext } from "react-hook-form"
import { Combobox } from "@/components/ui/combobox"
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { SCOPE_TEXT_SECTIONS, type ScopeFormValues } from "@/lib/scopes/scopeForm"
import {
  BILL_SHAPES,
  SCOPE_TYPES,
  TEMPLATE_TEXT_KEYS,
  type StoredScopeTemplate,
  type TemplateTextKey,
} from "@/lib/scopes/scopeTemplates"

/** Current templates for every type (null while loading or when the read fails). */
export function useScopeTemplates(): StoredScopeTemplate[] | null {
  const [templates, setTemplates] = useState<StoredScopeTemplate[] | null>(null)
  useEffect(() => {
    let cancelled = false
    fetch("/api/scopes-of-work/templates")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setTemplates(Array.isArray(d?.templates) ? d.templates : null))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return templates
}

/** The guidance tip under a section label, when the scope's type has one. */
export function SectionTip({ text }: { text?: string }) {
  return text ? <p className="text-xs text-muted-foreground">{text}</p> : null
}

/**
 * Fill the form from a type's template. Only empty sections, an untouched
 * single blank cost line and empty payment terms are filled: typed text is never replaced.
 */
function applyTemplateToForm(
  form: ReturnType<typeof useFormContext<ScopeFormValues>>,
  template: StoredScopeTemplate,
) {
  for (const key of TEMPLATE_TEXT_KEYS) {
    const text = template.sections[key]
    if (text && !String(form.getValues(key) ?? "").trim()) form.setValue(key, text, { shouldDirty: true })
  }
  const cost = form.getValues("cost")
  const blank = cost.every((c) => !String(c.description ?? "").trim() && !String(c.expense_category ?? "").trim() && !Number(c.cost))
  if (blank && template.fee_lines.length > 0) {
    form.setValue(
      "cost",
      template.fee_lines.map((l) => ({ expense_category: "Fees", description: l.description, cost: l.cost })),
      { shouldDirty: true },
    )
  }
  if (!form.getValues("bill_shape")) form.setValue("bill_shape", template.bill_shape, { shouldDirty: true })
  if (form.getValues("bill_shape") === "complimentary" && !Number(form.getValues("valued_at"))) {
    form.setValue("valued_at", template.valued_at, { shouldDirty: true })
  }
}

/** Type, how it bills and (complimentary only) the "valued at" figure. */
export function ScopeTypeFields({
  templates,
  prefillOnPick,
}: {
  templates: StoredScopeTemplate[] | null
  /** Create page: picking a type fills empty sections from its template. */
  prefillOnPick: boolean
}) {
  const form = useFormContext<ScopeFormValues>()
  const type = form.watch("scope_type")
  const template = templates?.find((t) => t.scope_type === type)
  const shape = form.watch("bill_shape")

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <FormField
        control={form.control}
        name="scope_type"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Type</FormLabel>
            <FormControl>
              <Combobox
                value={field.value}
                onValueChange={(v) => {
                  field.onChange(v)
                  const picked = templates?.find((t) => t.scope_type === v)
                  if (prefillOnPick && picked) applyTemplateToForm(form, picked)
                }}
                placeholder="Select type"
                searchPlaceholder="Search types..."
                options={SCOPE_TYPES.map((t) => ({ value: t.key, label: t.label }))}
              />
            </FormControl>
            {template ? (
              <p className="text-xs text-muted-foreground">
                {template.description}
                {template.approved ? "" : " Draft template, for Luke to edit."}
              </p>
            ) : null}
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="bill_shape"
        render={({ field }) => (
          <FormItem>
            <FormLabel>How it bills</FormLabel>
            <FormControl>
              <Combobox
                value={field.value}
                onValueChange={field.onChange}
                placeholder="Select"
                searchPlaceholder="Search..."
                options={BILL_SHAPES.map((s) => ({ value: s.key, label: s.label }))}
              />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      {shape === "complimentary" ? (
        <FormField
          control={form.control}
          name="valued_at"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Valued at (ex GST)</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={field.value}
                  onChange={(e) => field.onChange(Number(e.target.value) || 0)}
                />
              </FormControl>
              <p className="text-xs text-muted-foreground">Shown on the scope page. A complimentary scope bills nothing.</p>
              <FormMessage />
            </FormItem>
          )}
        />
      ) : null}
    </div>
  )
}

/** The eight free-text sections, with the type's guidance under each label. */
export function ScopeTextSectionFields({
  guidance,
  renderExtra,
  onEdit,
}: {
  guidance?: Partial<Record<TemplateTextKey, string>>
  /** Create page: AVA tools under each section (pack 5). */
  renderExtra?: (key: TemplateTextKey) => ReactNode
  onEdit?: (key: TemplateTextKey) => void
}) {
  const form = useFormContext<ScopeFormValues>()
  return (
    <>
      {SCOPE_TEXT_SECTIONS.map(({ key, label }) => (
        <FormField
          key={key}
          control={form.control}
          name={key}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{label}</FormLabel>
              <SectionTip text={guidance?.[key]} />
              <FormControl>
                <Textarea
                  {...field}
                  onChange={(e) => {
                    field.onChange(e)
                    onEdit?.(key)
                  }}
                  className="min-h-[120px]"
                />
              </FormControl>
              {renderExtra?.(key)}
              <FormMessage />
            </FormItem>
          )}
        />
      ))}
    </>
  )
}
