"use client"

/**
 * "Looking at" on the Codex Tasks tab (Q670): my tasks, one client's tasks,
 * or (when `agency` is given) the agency summary. Presentational.
 */
import { Combobox } from "@/components/ui/combobox"
import { Segmented, SegmentedItem } from "@/components/ui/segmented"

export type LookingAtValue = "me" | "client" | "agency"

export function LookingAt({
  value,
  clientId,
  clients,
  agency = false,
  onMe,
  onClient,
  onAgency,
}: {
  value: LookingAtValue
  clientId: string
  clients: ReadonlyArray<{ id: number; label: string }>
  /** Show the Agency choice (admins). */
  agency?: boolean
  onMe: () => void
  onClient: (clientId: string) => void
  onAgency?: () => void
}) {
  const firstClient = clients[0] ? String(clients[0].id) : ""
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span id="codex-looking-at" className="text-sm font-semibold text-foreground">
        Looking at
      </span>
      <Segmented
        value={value}
        onValueChange={(next) => {
          if (next === "me") onMe()
          else if (next === "client") onClient(clientId || firstClient)
          else if (next === "agency") onAgency?.()
        }}
        aria-labelledby="codex-looking-at"
      >
        <SegmentedItem value="me">Me</SegmentedItem>
        <SegmentedItem value="client" disabled={clients.length === 0}>
          A client
        </SegmentedItem>
        {agency ? <SegmentedItem value="agency">Agency</SegmentedItem> : null}
      </Segmented>
      {value === "client" ? (
        <Combobox
          id="codex-looking-at-client"
          options={clients.map((c) => ({ value: String(c.id), label: c.label }))}
          value={clientId}
          onValueChange={(v) => {
            if (v) onClient(v)
          }}
          placeholder="Pick a client"
          searchPlaceholder="Search clients…"
          buttonClassName="h-8 w-[14rem]"
        />
      ) : null}
    </div>
  )
}
