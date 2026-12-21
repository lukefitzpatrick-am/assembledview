"use client"

import { useState } from "react"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { PublisherMark } from "@/components/brand/EntityMark"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { cssHexFromStored, NATIVE_COLOR_INPUT_FALLBACK } from "@/lib/publisher/publisherColourFormUtils"
import { Checkbox } from "@/components/ui/checkbox"
import {
  announceInvalid,
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  focusServerErrorOnClose,
  showServerFieldErrors,
} from "@/components/ui/form"
import { Combobox } from "@/components/ui/combobox"
import { SavingModal } from "@/components/ui/saving-modal"
import { SuccessModal } from "@/components/ui/success-modal"
import { useToast } from "@/components/ui/use-toast"
import { BestPracticeEditor } from "@/components/best-practice/BestPracticeEditor"
import { EMPTY_BEST_PRACTICE, type BestPractice } from "@/lib/types/bestPractice"
import { apiFailureToast } from "@/components/ui/apiFailureToast"
import { fieldErrorsOnForm, readApiError } from "@/lib/http/readApiError"
import {
  PUBLISHER_FIELD_LABELS,
  publisherCreateSchema,
  type PublisherCreateInput,
  type PublisherCreateValues,
} from "@/lib/validations/publisher"

type PublisherFormValues = PublisherCreateValues

/** The created row as POST /api/publishers returns it (fields the callers read). */
export type CreatedPublisher = {
  id?: number | string | null
  publisher_name?: string | null
  publisherid?: string | null
  billingagency?: string | null
}

interface AddPublisherFormProps {
  onSuccess: (created?: CreatedPublisher) => void
  /** Prefill, e.g. the typed name from the editor's publisher guard (B19). */
  initialValues?: Partial<PublisherCreateInput>
}

export function AddPublisherForm({ onSuccess, initialValues }: AddPublisherFormProps) {
  const { toast } = useToast()
  const [isSaving, setIsSaving] = useState(false)
  const [showSuccess, setShowSuccess] = useState(false)

  const numberOrUndefined = (value: string, valueAsNumber: number) => {
    if (value === "") return undefined
    return Number.isFinite(valueAsNumber) ? valueAsNumber : undefined
  }

  const form = useForm<PublisherCreateInput, unknown, PublisherFormValues>({
    resolver: zodResolver(publisherCreateSchema),
    // Q862: fields are checked as you type (not on leaving a field, which would clear a server message).
    mode: "onChange",
    defaultValues: {
      publisher_name: "",
      publisherid: "",
      publishertype: "direct",
      billingagency: "assembled media",
      financecode: "",
      publisher_colour: null,
      best_practice: null,
      pub_television: false,
      pub_radio: false,
      pub_newspaper: false,
      pub_magazines: false,
      pub_ooh: false,
      pub_cinema: false,
      pub_digidisplay: false,
      pub_digiaudio: false,
      pub_digivideo: false,
      pub_bvod: false,
      pub_integration: false,
      pub_search: false,
      pub_socialmedia: false,
      pub_progdisplay: false,
      pub_progvideo: false,
      pub_progbvod: false,
      pub_progaudio: false,
      pub_progooh: false,
      pub_influencers: false,
      radio_comms: 0,
      newspaper_comms: 0,
      television_comms: 0,
      magazines_comms: 0,
      ooh_comms: 0,
      cinema_comms: 0,
      digidisplay_comms: 0,
      digiaudio_comms: 0,
      digivideo_comms: 0,
      bvod_comms: 0,
      integration_comms: 0,
      search_comms: 0,
      socialmedia_comms: 0,
      progdisplay_comms: 0,
      progvideo_comms: 0,
      progbvod_comms: 0,
      progaudio_comms: 0,
      progooh_comms: 0,
      influencers_comms: 0,
      ...initialValues,
    },
  })

  async function onSubmit(data: PublisherFormValues) {
    setIsSaving(true)
    try {
      const response = await fetch("/api/publishers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
      })

      if (!response.ok) {
        const failure = await readApiError(response, "The publisher wasn't created. Try again. Nothing was saved.")
        // A name or ID clash shows on its field, not in a toast (B58).
        if (showServerFieldErrors(form, fieldErrorsOnForm(failure, Object.keys(form.getValues())), PUBLISHER_FIELD_LABELS)) return
        // Q858-869: the server's plain words and reference, once.
        toast(apiFailureToast(`Couldn't create ${data.publisher_name || "the publisher"}`, failure))
        return
      }

      const created: unknown = await response.json().catch(() => null)
      setShowSuccess(true)
      onSuccess(created && typeof created === "object" ? (created as CreatedPublisher) : undefined)
    } catch {
      toast({
        title: `Couldn't create ${data.publisher_name || "the publisher"}`,
        description: "The app couldn't reach the server. Check your connection and try again. Nothing was saved.",
        variant: "destructive",
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit, announceInvalid(PUBLISHER_FIELD_LABELS))} className="space-y-8 max-w-6xl mx-auto">
          <FormField
            control={form.control}
            name="publisher_name"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Publisher Name <span className="text-destructive">*</span>
                </FormLabel>
                <FormControl>
                  <Input {...field} value={field.value || ""} placeholder="Enter details" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="publisherid"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Publisher ID <span className="text-destructive">*</span>
                </FormLabel>
                <FormControl>
                  <Input {...field} value={field.value || ""} placeholder="Enter details" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="publishertype"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Publisher Type</FormLabel>
                <FormControl>
                  <Combobox
                    value={field.value}
                    onValueChange={field.onChange}
                    placeholder="Select publisher type"
                    searchPlaceholder="Search publisher types..."
                    options={[
                      { value: "direct", label: "Direct" },
                      { value: "internal_biddable", label: "Internal Biddable" },
                    ]}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="billingagency"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Billing Agency</FormLabel>
                <FormControl>
                  <Combobox
                    value={field.value}
                    onValueChange={field.onChange}
                    placeholder="Select billing agency"
                    searchPlaceholder="Search billing agencies..."
                    options={[
                      { value: "advertising associates", label: "Advertising Associates" },
                      { value: "assembled media", label: "Assembled Media" },
                    ]}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="financecode"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Finance Code <span className="text-destructive">*</span>
                </FormLabel>
                <FormControl>
                  <Input {...field} value={field.value || ""} placeholder="Enter details" />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="publisher_colour"
            render={({ field }) => {
              const stored = field.value
              const cssHex = cssHexFromStored(stored)
              const hasValidHex = cssHex != null

              return (
                <FormItem className="flex flex-col space-y-1.5">
                  <FormLabel className="text-sm font-medium text-muted-foreground">Brand Colour</FormLabel>
                  <FormControl>
                    <div className="flex items-center gap-3">
                      <PublisherMark
                        name={form.watch("publisher_name") || "Publisher"}
                        colour={cssHex}
                        size="md"
                      />
                      <input
                        id="publisher-brand-colour-picker"
                        type="color"
                        className="h-9 w-12 cursor-pointer rounded border-0 bg-transparent p-0"
                        value={hasValidHex ? cssHex : NATIVE_COLOR_INPUT_FALLBACK}
                        onChange={(e) => field.onChange(e.target.value)}
                        aria-label="Brand colour"
                      />
                      <Input
                        className="w-28 font-mono text-xs"
                        placeholder="Brand hex"
                        value={stored ?? ""}
                        onChange={(e) => {
                          const v = e.target.value
                          field.onChange(v.trim() === "" ? null : v)
                        }}
                        onBlur={field.onBlur}
                        name={field.name}
                        ref={field.ref}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-xs"
                        onClick={() => field.onChange(null)}
                      >
                        Clear
                      </Button>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )
            }}
          />

          <div className="border border-black p-4 rounded-md">
            <h3 className="text-lg font-semibold mb-4">Media Types Offered</h3>
            <div className="grid grid-cols-3 gap-4">
              {[
                "television",
                "radio",
                "newspaper",
                "magazines",
                "ooh",
                "cinema",
                "digidisplay",
                "digiaudio",
                "digivideo",
                "bvod",
                "integration",
                "search",
                "socialmedia",
                "progdisplay",
                "progvideo",
                "progbvod",
                "progaudio",
                "progooh",
                "influencers",
              ].map((medium) => (
                <FormField
                  key={medium}
                  control={form.control}
                  name={`pub_${medium}` as keyof PublisherFormValues}
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                      <FormControl>
                        <Checkbox
                          checked={field.value === true}
                          onCheckedChange={(c) => field.onChange(c === true)}
                        />
                      </FormControl>
                      <div className="space-y-1 leading-none">
                        <FormLabel>{medium.charAt(0).toUpperCase() + medium.slice(1)}</FormLabel>
                      </div>
                    </FormItem>
                  )}
                />
              ))}
            </div>
          </div>

          <FormField
            control={form.control}
            name="best_practice"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Best Practice Notes</FormLabel>
                <FormControl>
                  <BestPracticeEditor
                    value={(field.value as BestPractice) ?? EMPTY_BEST_PRACTICE}
                    onChange={field.onChange}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid grid-cols-3 gap-6">
            {[
              "radio",
              "newspaper",
              "television",
              "magazines",
              "ooh",
              "cinema",
              "digidisplay",
              "digiaudio",
              "digivideo",
              "bvod",
              "integration",
              "search",
              "socialmedia",
              "progdisplay",
              "progvideo",
              "progbvod",
              "progaudio",
              "progooh",
              "influencers",
            ].map((medium) => (
              <FormField
                key={medium}
                control={form.control}
                name={`${medium}_comms` as keyof PublisherFormValues}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="whitespace-nowrap">{`${medium.charAt(0).toUpperCase() + medium.slice(1)} Commission`}</FormLabel>
                    <div className="relative">
                      <FormControl>
                        <Input
                          {...field}
                          className="pr-7"
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min={0}
                          max={100}
                          value={(field.value as number | undefined) ?? ""}
                          onChange={(e) => field.onChange(numberOrUndefined(e.target.value, e.target.valueAsNumber))}
                          placeholder="0"
                        />
                      </FormControl>
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                        %
                      </span>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
          </div>

          <Button type="submit" disabled={isSaving}>
            {isSaving ? "Creating…" : "Create Publisher"}
          </Button>
        </form>
      </Form>

      <SavingModal isOpen={isSaving} onCloseAutoFocus={focusServerErrorOnClose(form)} />
      <SuccessModal
        isOpen={showSuccess}
        onClose={() => setShowSuccess(false)}
        message="Publisher created successfully!"
      />
    </>
  )
}

