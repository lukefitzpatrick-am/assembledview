"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { AlertCircle, Save } from "lucide-react"

import { ClientMark } from "@/components/brand/EntityMark"
import { EditClientForm } from "@/components/EditClientForm"
import { SlideOver } from "@/components/ui/SlideOver"

export interface ClientDetailsSlideOverProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  clientRecord: Record<string, unknown> | null
  /** @deprecated Paints only ClientMark. */
  brandColour?: string
}

export function ClientDetailsSlideOver({
  open,
  onOpenChange,
  clientRecord,
  brandColour,
}: ClientDetailsSlideOverProps) {
  const router = useRouter()
  const [dirty, setDirty] = useState(false)

  const idRaw = clientRecord?.id
  const idNum = typeof idRaw === "number" ? idRaw : Number(idRaw)
  const canEdit = clientRecord != null && Number.isFinite(idNum)

  const formClient = canEdit
    ? { ...clientRecord, id: idNum, keyphone: String(clientRecord.keyphone ?? "") }
    : null

  // The form keeps what was saved. Remounting it here (it was keyed on a save
  // counter) reset it to the row the page loaded with, so a saved edit looked
  // lost. Refresh the page data instead; the form is not remounted.
  const handleSuccess = () => {
    router.refresh()
  }

  const clientName =
    typeof clientRecord?.client_name === "string"
      ? clientRecord.client_name
      : typeof clientRecord?.name === "string"
        ? clientRecord.name
        : "Client"

  return (
    <SlideOver
      open={open}
      onOpenChange={onOpenChange}
      dirty={dirty}
      title="Client details"
      description={`View and manage ${clientName} information`}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {formClient ? (
            <div className="space-y-6 p-6">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <ClientMark name={clientName} colour={brandColour} size="lg" />
                <div>
                  <h3 className="font-semibold text-foreground">Account Information</h3>
                  <p className="text-sm text-muted-foreground">Core client details and contact information</p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card/50 p-4">
                <EditClientForm
                  layout="panel"
                  client={formClient as never}
                  onSuccess={handleSuccess}
                  onDirtyChange={setDirty}
                />
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
                <Save className="h-4 w-4 shrink-0" />
                <span>Changes are saved when you click the save button above.</span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-pacing-behind-bg">
                <AlertCircle className="h-8 w-8 text-status-behind-fg" />
              </div>
              <h3 className="mb-2 font-semibold text-foreground">Client Record Not Found</h3>
              <p className="max-w-[280px] text-sm text-muted-foreground">
                No matching client record in Xano for this slug. Check client name and slug configuration.
              </p>
            </div>
          )}
        </div>
      </div>
    </SlideOver>
  )
}
