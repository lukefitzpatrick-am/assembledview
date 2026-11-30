"use client"

/**
 * First-run tour of Tasks (Codex phase 5, switch `codex_onboarding`): the
 * four steps of the Tasks help topic, one at a time, each with Show me.
 * Done or Skip hides it on this browser for good (a per-viewer convenience,
 * so browser storage is enough; it shows again on another browser).
 */
import { useEffect, useState } from "react"
import { X } from "lucide-react"

import { showMe } from "@/components/help/Help"
import { Button } from "@/components/ui/button"
import { clientFeatureOn } from "@/lib/features/client"
import { HELP_TOPICS } from "@/lib/help/topics"

export const CODEX_TOUR_KEY = "codex-tour-v1-done"

function readDone(): boolean {
  try {
    return window.localStorage.getItem(CODEX_TOUR_KEY) === "1"
  } catch {
    return false
  }
}

function writeDone() {
  try {
    window.localStorage.setItem(CODEX_TOUR_KEY, "1")
  } catch {
    // Private window or blocked storage: the tour just shows again next time.
  }
}

export function CodexTourCard({
  step,
  onBack,
  onNext,
  onClose,
}: {
  step: number
  onBack: () => void
  onNext: () => void
  onClose: () => void
}) {
  const steps = HELP_TOPICS["/tasks"]?.steps ?? []
  const current = steps[step]
  if (!current) return null
  const last = step === steps.length - 1
  return (
    <section
      aria-labelledby="codex-tour-title"
      className="rounded-card border border-border bg-card p-4 shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="codex-tour-title" className="text-sm font-semibold">
          Welcome to Tasks: step {step + 1} of {steps.length}
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Skip the tour">
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
      <p className="mt-2 text-sm leading-relaxed" aria-live="polite">
        {current.text}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {current.anchor ? (
          <Button type="button" size="sm" variant="outline" onClick={() => showMe(current.anchor!)}>
            Show me
          </Button>
        ) : null}
        <span className="ml-auto flex gap-2">
          {step > 0 ? (
            <Button type="button" size="sm" variant="ghost" onClick={onBack}>
              Back
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={last ? onClose : onNext}>
            {last ? "Done" : "Next"}
          </Button>
        </span>
      </div>
    </section>
  )
}

export function CodexTour() {
  const on = clientFeatureOn("codex_onboarding")
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)

  // Read storage after mount so the server render and the first client render agree.
  useEffect(() => {
    if (on && !readDone()) setOpen(true)
  }, [on])

  if (!on || !open) return null
  const close = () => {
    writeDone()
    setOpen(false)
  }
  return <CodexTourCard step={step} onBack={() => setStep((s) => Math.max(0, s - 1))} onNext={() => setStep((s) => s + 1)} onClose={close} />
}
