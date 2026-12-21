"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import { openAvaChat, setAssistantContext } from "@/lib/assistantBridge"
import { useCloseOnAvaOpen } from "@/hooks/useCloseOnAvaOpen"
import type { CampaignDetailPayload } from "@/lib/pacing/detail/types"
import { scenarioLinesFromDetail } from "@/lib/pacing/scenario/fromLineCard"
import type { SavedScenario } from "@/lib/pacing/scenario/savedScenarios"
import type { ScenarioLine } from "@/lib/pacing/scenario/types"
import { usePacingFilterStore } from "@/lib/pacing/usePacingFilterStore"
import { ScenarioPlannerPanel } from "./ScenarioPlannerPanel"
import { failureText, readApiError } from "@/lib/http/readApiError"

export type ScenarioPlannerOpenOptions = {
  lineItemId?: string
  date_from?: string
  date_to?: string
}

type ScenarioPlannerContextValue = {
  open: (mba: string, opts?: ScenarioPlannerOpenOptions) => void
  close: () => void
  mba: string | null
}

const ScenarioPlannerContext = createContext<ScenarioPlannerContextValue | null>(null)

export function useScenarioPlanner(): ScenarioPlannerContextValue | null {
  return useContext(ScenarioPlannerContext)
}

export function ScenarioPlannerTrigger({
  mba,
  className,
  children,
}: {
  mba: string
  className?: string
  children: ReactNode
}) {
  const planner = useScenarioPlanner()
  return (
    <button
      type="button"
      className={className}
      onClick={() => planner?.open(mba)}
    >
      {children}
    </button>
  )
}

function linesFromPayload(payload: CampaignDetailPayload, asOf: string): ScenarioLine[] {
  if (payload.scenarioLines?.length) return payload.scenarioLines
  return scenarioLinesFromDetail({
    lines: payload.lines,
    asOf,
    expectedToDate: payload.row.expectedToDate,
  })
}

export function ScenarioPlannerProvider({ children }: { children: ReactNode }) {
  const asOf = usePacingFilterStore((s) => s.filters.as_of_date)
  const [mba, setMba] = useState<string | null>(null)
  const [payload, setPayload] = useState<CampaignDetailPayload | null>(null)
  const [saved, setSaved] = useState<SavedScenario[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preset, setPreset] = useState<ScenarioPlannerOpenOptions | null>(null)

  const close = useCallback(() => {
    setMba(null)
    setPayload(null)
    setSaved([])
    setError(null)
    setPreset(null)
  }, [])
  // C-349: Draft a note closes the planner before AVA opens.
  useCloseOnAvaOpen(mba != null, close)

  const open = useCallback((nextMba: string, opts?: ScenarioPlannerOpenOptions) => {
    const mbaNumber = nextMba.trim()
    if (!mbaNumber) return
    setPreset(opts ?? null)
    setMba(mbaNumber)
  }, [])

  const load = useCallback(
    async (mbaNumber: string) => {
      setLoading(true)
      setError(null)
      const qs = new URLSearchParams({ asOfDate: asOf })
      try {
        const [campaignRes, savedRes] = await Promise.all([
          fetch(`/api/pacing/campaign/${encodeURIComponent(mbaNumber)}?${qs}`, {
            credentials: "include",
            cache: "no-store",
          }),
          fetch(`/api/pacing/scenarios?mba=${encodeURIComponent(mbaNumber)}`, {
            credentials: "include",
            cache: "no-store",
          }),
        ])
        if (!campaignRes.ok) throw new Error(failureText(await readApiError(campaignRes, "This couldn't load. Try again.")))
        const campaign = (await campaignRes.json()) as CampaignDetailPayload
        setPayload(campaign)
        if (savedRes.ok) {
          const json = (await savedRes.json()) as { scenarios?: SavedScenario[] }
          setSaved(json.scenarios ?? [])
        } else {
          setSaved([])
        }
      } catch (err) {
        setError(String((err as Error)?.message || err))
      } finally {
        setLoading(false)
      }
    },
    [asOf],
  )

  useEffect(() => {
    if (!mba) return
    void load(mba)
  }, [mba, load])

  const value = useMemo(() => ({ open, close, mba }), [open, close, mba])

  return (
    <ScenarioPlannerContext.Provider value={value}>
      {children}
      {mba ? (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) close()
          }}
        >
          <DialogContent
            layer="nested"
            aria-describedby={undefined}
            // Only Escape and the X close it: a stray click outside must not lose the levers set.
            onInteractOutside={(event) => event.preventDefault()}
            className="block max-h-[90vh] w-[calc(100%-2rem)] max-w-6xl overflow-y-auto rounded-frame bg-card p-5 sm:rounded-frame"
          >
            <DialogTitle className="sr-only">Scenario planner</DialogTitle>
            {loading && !payload ? (
              <div className="space-y-3">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-40 w-full" />
              </div>
            ) : error && !payload ? (
              <p className="text-sm text-status-critical-fg">{error}</p>
            ) : payload ? (
              <ScenarioPlannerPanel
                key={`${mba}:${preset?.lineItemId ?? ""}:${preset?.date_from ?? ""}:${preset?.date_to ?? ""}`}
                mba={mba}
                campaignName={payload.row.campaignName}
                versionNumber={payload.row.versionNumber}
                asOf={asOf}
                lines={linesFromPayload(payload, asOf)}
                initialLineItemId={preset?.lineItemId}
                initialBurstStart={preset?.date_from}
                initialBurstEnd={preset?.date_to}
                saved={saved}
                onRequestCampaign={(next) => setMba(next)}
                onDraftNote={(draft) => {
                  setAssistantContext({
                    pageContext: {
                      entities: { mbaNumber: mba, campaignName: payload.row.campaignName },
                    },
                  })
                  openAvaChat({ message: draft.message })
                }}
                containedTasks={{ clientId: payload.clientId ?? null }}
                onSave={async (input) => {
                  const res = await fetch("/api/pacing/scenarios", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      mbaNumber: mba,
                      versionNumber: payload.row.versionNumber,
                      name: input.name,
                      levers: input.levers,
                      result: input.result,
                    }),
                  })
                  if (!res.ok) throw new Error(failureText(await readApiError(res, "This couldn't load. Try again.")))
                  const json = (await res.json()) as { scenario: SavedScenario }
                  setSaved((current) => [json.scenario, ...current])
                  return json.scenario
                }}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </ScenarioPlannerContext.Provider>
  )
}
